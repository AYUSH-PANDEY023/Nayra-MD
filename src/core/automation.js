import { randomInt } from "node:crypto";
import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { BoundedCache } from "./cache.js";
import { RateLimiter } from "./limiter.js";
import {
  contactIds,
  isViewOnce,
  overlaps,
  resolveIds,
  userIds,
} from "./identity.js";

export class Automation {
  constructor({ config, dispatcher, logger, now = Date.now }) {
    Object.assign(this, { config, dispatcher, logger, now });
    this.startedAt = now();
    this.seen = new BoundedCache(2048, 86_400_000, now);
    this.limiter = new RateLimiter({ maxKeys: 1, now });
    this.queue = [];
  }
  accept(message, socket, isActive) {
    const { key } = message;
    const status = key?.remoteJid === "status@broadcast";
    const group = key?.remoteJid?.endsWith("@g.us");
    if (
      status
        ? !(this.config.autoStatusView || this.config.autoStatusReact)
        : !(this.config.autoReadMessages || this.config.autoReactMessages) ||
          !["all", group ? "group" : "pm"].includes(
            this.config.autoMessageScope,
          )
    )
      return;
    if (
      !key?.id ||
      key.id.length > 256 ||
      key.fromMe ||
      (!status &&
        !/^\d{1,30}(?:-\d{1,20})?@(?:s\.whatsapp\.net|lid|g\.us)$/.test(
          key.remoteJid,
        ))
    )
      return;
    const timestamp = Number(message.messageTimestamp) * 1000;
    if (
      !Number.isFinite(timestamp) ||
      timestamp > this.now() + 30_000 ||
      this.now() - timestamp > (status ? 86_400_000 : 120_000) ||
      (!status && timestamp < this.startedAt - 5000)
    )
      return;
    const content = normalizeMessageContent(message.message);
    if (
      isViewOnce(message.message) ||
      !content ||
      ![
        "conversation",
        "extendedTextMessage",
        "imageMessage",
        "videoMessage",
        "audioMessage",
        "stickerMessage",
        "documentMessage",
        "contactMessage",
        "locationMessage",
      ].some((type) => content[type])
    )
      return;
    const ids = userIds(
      status || group ? key.participant : key.remoteJid,
      status || group ? key.participantAlt : key.remoteJidAlt,
    );
    if (!ids.length || overlaps(ids, contactIds(socket.user))) return;
    this.enqueue(
      {
        key: { ...key },
        ids,
        chat: key.remoteJid,
        status,
        group,
        socket,
        isActive,
        expiresAt: timestamp + (status ? 86_400_000 : 120_000),
      },
      `${key.remoteJid}:${ids[0]}:${key.id}`,
    );
  }
  call(call, socket, isActive) {
    if (
      !this.config.autoRejectCalls ||
      call.status !== "offer" ||
      call.offline ||
      call.isGroup ||
      typeof call.id !== "string" ||
      !call.id.length ||
      call.id.length > 256
    )
      return;
    const ids = userIds(call.from, call.callerPn);
    if (!ids.length || overlaps(ids, contactIds(socket.user))) return;
    this.enqueue(
      {
        call: { id: call.id, from: call.from },
        ids,
        socket,
        isActive,
        expiresAt: this.now() + 30_000,
      },
      `call:${ids[0]}:${call.id}`,
    );
  }
  enqueue(event, id) {
    if (!event.isActive() || this.queue.length >= 64 || this.seen.get(id))
      return;
    this.seen.set(id, true);
    this.queue.push(event);
    this.start();
  }
  start() {
    this.running ??= (async () => {
      while (this.queue.length) {
        const event = this.queue.shift();
        try {
          await this.process(event);
        } catch (err) {
          if (event.isActive())
            this.logger.warn({ err, reason: "policy" }, "automation_failed");
        }
      }
    })().finally(() => {
      this.running = null;
      if (this.queue.length) this.start();
    });
  }
  async process(event) {
    const { socket, isActive, key, chat, status, group, call } = event;
    if (!isActive() || event.expiresAt <= this.now()) return;
    const ids = await resolveIds(socket, event.ids);
    const settings = await this.dispatcher.moderation.read();
    if (
      !isActive() ||
      overlaps(ids, contactIds(socket.user)) ||
      overlaps(ids, settings.bannedUsers) ||
      settings.bannedGroups.includes(chat)
    )
      return;
    const moderator = overlaps(ids, [
      ...this.config.owners,
      ...settings.moderators,
    ]);
    if (
      settings.mode === "self" ||
      (settings.mode === "private" && !moderator) ||
      (!group && !settings.pmEnabled && !moderator)
    )
      return;
    const effect = async (reason, run) => {
      if (
        !isActive() ||
        event.expiresAt <= this.now() ||
        !this.limiter.take("actions", this.config.autoActionRate, 60_000) ||
        !this.dispatcher.limiter.take(
          "outbound",
          this.config.outboundRate,
          this.config.outboundWindowMs,
        )
      )
        return;
      try {
        await run();
      } catch (err) {
        if (isActive()) this.logger.warn({ err, reason }, "automation_failed");
      }
    };
    if (call)
      return effect("reject_call", () => socket.rejectCall(call.id, call.from));
    if (status ? this.config.autoStatusView : this.config.autoReadMessages)
      await effect(status ? "status_view" : "message_read", () =>
        socket.readMessages([key]),
      );
    if (status ? this.config.autoStatusReact : this.config.autoReactMessages) {
      const text =
        this.config.autoReactEmojis[
          randomInt(this.config.autoReactEmojis.length)
        ];
      await effect(status ? "status_react" : "message_react", () =>
        socket.sendMessage(
          chat,
          { react: { text, key } },
          status
            ? {
                statusJidList: [
                  ids.find((id) => id.endsWith("@s.whatsapp.net")) ?? ids[0],
                ],
              }
            : undefined,
        ),
      );
    }
  }
  reset() {
    this.queue.length = 0;
  }
  async drain() {
    while (this.running) await this.running;
  }
  async close() {
    this.reset();
    await this.drain();
    this.seen.clear();
    this.limiter.clear();
  }
}
