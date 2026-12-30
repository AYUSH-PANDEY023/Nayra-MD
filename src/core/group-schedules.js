import { GameStore } from "../storage/game-store.js";
import { CommandError } from "./moderation.js";

export const scheduleDefaults = { cards: 60, pokemon: 90, news: 1440 };
export class GroupSchedules {
  constructor(store, config, now = Date.now) {
    this.db = new GameStore(store, config, "group-schedules");
    this.now = now;
  }
  update(chat, kind, mode, minutes) {
    return this.db.transaction(async (tx) => {
      const rows = (await tx.get("schedules")) ?? [];
      if (!kind)
        return (
          rows
            .filter((row) => row.chat === chat)
            .map((row) => row.kind + " · every " + row.minutes + " minutes")
            .join("\n") || "No schedules in this group."
        );
      const filtered = rows.filter(
        (row) => row.chat !== chat || row.kind !== kind,
      );
      if (mode === "on") {
        if (filtered.length >= 96)
          throw new CommandError("This bot's schedules are full.");
        filtered.push({
          chat,
          kind,
          minutes,
          next: this.now() + minutes * 60_000,
        });
      }
      tx.set("schedules", filtered);
      return (
        kind +
        (mode === "on"
          ? " scheduled every " + minutes + " minutes."
          : " scheduling is off.")
      );
    });
  }
  due() {
    return this.db.transaction(async (tx) => {
      const rows = (await tx.get("schedules")) ?? [];
      const now = this.now();
      const selected = rows
        .filter((row) => row.next <= now)
        .sort((a, b) => a.next - b.next)
        .slice(0, 2);
      for (const row of selected) row.next = now + row.minutes * 60_000;
      if (selected.length) tx.set("schedules", rows);
      return selected;
    });
  }
}
