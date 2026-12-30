import { createHmac } from "node:crypto";
import { recordCodec as authCodec } from "../storage/crypto.js";
import {
  applyRanking,
  rankedRows,
  rankingGroup,
  rankingKey,
  rankingPlayer,
  rankingWeek,
} from "./group-rankings.js";

export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);
export function validDay(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") &&
    !Number.isNaN(Date.parse(value)) &&
    utcDay(new Date(value)) === value
  );
}
const empty = () => ({ processed: 0, failed: 0, dropped: 0 });
const add = (target, values) => {
  for (const key of Object.keys(empty()))
    target[key] = (target[key] ?? 0) + (values[key] ?? 0);
};

export class Usage {
  constructor(store, config, now = () => new Date()) {
    this.store = store;
    this.namespace = `${config.sessionId}:usage`;
    this.codec = authCodec(config.authKey, this.namespace);
    this.key = config.authKey;
    this.now = now;
    this.pending = new Map();
    this.pendingPlayers = new Map();
    this.pendingPlayerCount = 0;
    this.writing = Promise.resolve();
  }
  record(chat, kind, outcome, actor) {
    if (
      !Object.hasOwn(empty(), outcome) ||
      !["group", "pm"].includes(kind) ||
      typeof chat !== "string" ||
      chat.length > 256
    )
      return;
    const date = this.now();
    const day = utcDay(date);
    if (
      kind === "group" &&
      outcome === "processed" &&
      rankingGroup(chat) &&
      rankingPlayer(actor)
    ) {
      const week = rankingWeek(+date);
      this.recordPlayer(rankingKey(chat, week, "activity"), week, actor);
    }
    if (this.pending.size >= 4094) chat = `other-${kind}`;
    const digest = createHmac("sha256", Buffer.from(this.key, "hex"))
      .update(`nayra.usage:${chat}`)
      .digest("hex");
    const key = `${day}:${digest}`;
    if (!this.pending.has(key) && this.pending.size >= 4096) {
      this.overflowDropped = (this.overflowDropped ?? 0) + 1;
      return;
    }
    const entry = this.pending.get(key) ?? { day, chat, kind, ...empty() };
    entry[outcome]++;
    this.pending.set(key, entry);
  }
  recordPlayer(key, week, actor, count = 1) {
    let row = this.pendingPlayers.get(key);
    if (row && row.week > week) return;
    if (!row || row.week < week) {
      if (!row && this.pendingPlayers.size >= 256) return;
      this.pendingPlayerCount -= row?.players.size ?? 0;
      row = { week, players: new Map(), limited: false };
      this.pendingPlayers.set(key, row);
    }
    if (!row.players.has(actor)) {
      if (row.players.size >= 2048 || this.pendingPlayerCount >= 4096) {
        row.limited = true;
        return;
      }
      this.pendingPlayerCount++;
    }
    row.players.set(actor, (row.players.get(actor) ?? 0) + count);
  }
  async groupPlayers(chat, week) {
    await this.flush();
    const key = rankingKey(chat, week, "activity");
    const row = (await this.store.getMany(this.namespace, [key]))[key];
    return rankedRows(
      row === null ? null : this.codec.decode(row, key),
      week,
      (a, b) => b.commands - a.commands,
    );
  }
  flush() {
    if (this.activeFlush) return this.activeFlush;
    const task = this.writing.then(async () => {
      if (this.retryWrite) {
        await this.store.setMany(this.namespace, this.retryWrite);
        this.retryWrite = null;
        this.lastSavedAt = new Date().toISOString();
      }
      if (!this.pending.size && !this.pendingPlayers.size) return;
      const batch = this.pending;
      const playerBatch = this.pendingPlayers;
      this.pending = new Map();
      this.pendingPlayers = new Map();
      this.pendingPlayerCount = 0;
      try {
        const days = [...new Set([...batch.values()].map((row) => row.day))];
        const keys = [
          ...batch.keys(),
          ...playerBatch.keys(),
          ...days.map((day) => `${day}:!summary`),
        ];
        const saved = await this.store.getMany(this.namespace, keys);
        const updates = {};
        for (const [key, delta] of batch) {
          const row =
            saved[key] === null
              ? { ...delta, ...empty() }
              : this.codec.decode(saved[key], key);
          add(row, delta);
          updates[key] = this.codec.encode(row, key);
        }
        for (const day of days) {
          const key = `${day}:!summary`;
          const summary =
            saved[key] === null
              ? { day, group: empty(), pm: empty() }
              : this.codec.decode(saved[key], key);
          for (const row of batch.values())
            if (row.day === day) add(summary[row.kind], row);
          updates[key] = this.codec.encode(summary, key);
        }
        for (const [key, delta] of playerBatch) {
          const old =
            saved[key] === null ? null : this.codec.decode(saved[key], key);
          if (old && old.week > delta.week) continue;
          const row = applyRanking(
            old,
            delta.week,
            delta.players,
            (previous, commands) => ({
              commands: (previous?.commands ?? 0) + commands,
            }),
          );
          row.limited ||= delta.limited;
          updates[key] = this.codec.encode(row, key);
        }
        this.retryWrite = updates;
        await this.store.setMany(this.namespace, updates);
        this.retryWrite = null;
        this.lastSavedAt = new Date().toISOString();
      } catch (error) {
        if (!this.retryWrite) {
          for (const [key, value] of batch) {
            const current = this.pending.get(key);
            if (current) add(current, value);
            else if (this.pending.size < 4096) this.pending.set(key, value);
            else
              this.overflowDropped =
                (this.overflowDropped ?? 0) +
                value.processed +
                value.failed +
                value.dropped;
          }
          for (const [key, older] of playerBatch) {
            for (const [actor, count] of older.players)
              this.recordPlayer(key, older.week, actor, count);
            const current = this.pendingPlayers.get(key);
            if (current?.week === older.week) current.limited ||= older.limited;
          }
        }
        throw error;
      }
    });
    const tracked = task.finally(() => {
      if (this.activeFlush === tracked) this.activeFlush = null;
    });
    this.activeFlush = tracked;
    this.writing = tracked.catch(() => {});
    return tracked;
  }
  async read(day, after = "") {
    if (!validDay(day))
      throw Object.assign(new Error("Choose a valid UTC date."), {
        status: 400,
      });
    const prefix = `${day}:`;
    if (after && (!after.startsWith(prefix) || after.length > 80))
      throw Object.assign(new Error("Invalid usage cursor."), { status: 400 });
    const rows = await this.store.list(this.namespace, {
      prefix,
      after,
      limit: 250,
    });
    const summaryKey = `${day}:!summary`;
    const summary = (await this.store.getMany(this.namespace, [summaryKey]))[
      summaryKey
    ];
    return {
      day,
      timezone: "UTC",
      summary:
        summary === null
          ? { day, group: empty(), pm: empty() }
          : this.codec.decode(summary, summaryKey),
      rows: rows
        .filter((row) => row.key !== summaryKey)
        .map((row) => this.codec.decode(row.value, row.key)),
      next: rows.length === 250 ? rows.at(-1).key : null,
      lastSavedAt: this.lastSavedAt ?? null,
      overflowDropped: this.overflowDropped ?? 0,
    };
  }
}
