import { BoundedCache } from "./cache.js";
import { CommandError } from "./moderation.js";

export class Away {
  constructor(now = Date.now) {
    this.now = now;
    this.users = new BoundedCache(2_048, 86_400_000, now);
    this.notices = new BoundedCache(1_024, 60_000, now);
  }
  set(ids, reason = "") {
    if (!ids.length)
      throw new CommandError("Your WhatsApp identity is unavailable.");
    const value = {
      ids,
      since: this.now(),
      reason: reason
        .replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ")
        .trim()
        .slice(0, 120),
    };
    for (const id of ids) this.users.set(id, value);
    return "🌙 You're marked away for up to 24 hours. Your next message clears it.";
  }
  clear(ids) {
    const entry = ids.map((id) => this.users.get(id)).find(Boolean);
    if (!entry) return false;
    for (const id of entry.ids) this.users.del(id);
    return true;
  }
  has(ids) {
    return ids.some((id) => this.users.get(id));
  }
  notice(chat, ids) {
    for (const id of ids) {
      const entry = this.users.get(id);
      if (!entry) continue;
      const key = `${chat}:${entry.ids[0]}`;
      if (this.notices.get(key)) continue;
      this.notices.set(key, true);
      const minutes = Math.floor((this.now() - entry.since) / 60_000);
      return `🌙 A participant you addressed is away (${minutes} min).${entry.reason ? `\nReason: ${entry.reason}` : ""}`;
    }
    return null;
  }
}
