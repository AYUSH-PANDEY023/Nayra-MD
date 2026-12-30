import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { BoundedCache } from "./cache.js";
import { contactIds, isViewOnce, overlaps, userIds } from "./identity.js";
import { findMedia, validPath } from "./media.js";
import { messagePath } from "./revive-debug.js";

export class ReviveHandler {
  #entries;

  constructor(now) {
    this.#entries = new BoundedCache(128, 120_000, now);
  }

  clear() {
    for (const { value } of this.#entries.entries.values()) value.wake?.();
    this.#entries.clear();
  }

  prune() {
    this.#entries.prune();
  }

  forget({ keys, jid, all }) {
    const remove = (id) => {
      this.#entries.get(id)?.wake?.();
      this.#entries.del(id);
    };
    if (all) {
      for (const id of this.#entries.entries.keys())
        if (id.startsWith(`${jid}:`)) remove(id);
    }
    for (const key of keys ?? []) remove(`${key.remoteJid}:${key.id}`);
  }

  remember({ key, message }, bot, source = "notify") {
    const flagged = isViewOnce(message);
    if (!flagged && key.isViewOnce !== true) return;
    const media = findMedia(normalizeMessageContent(message));
    const authors = key.fromMe
      ? contactIds(bot)
      : key.remoteJid.endsWith("@g.us")
        ? userIds(key.participant, key.participantAlt)
        : userIds(key.remoteJid, key.remoteJidAlt);
    const id = `${key.remoteJid}:${key.id}`;
    const prior = this.#entries.get(id);
    if (source === "update" && prior?.flags.source !== "notify") return;
    const live = source === "notify" || source === "update";
    if (prior && (prior.complete || !live || !overlaps(prior.authors, authors)))
      return;
    const { directPath, mediaKey, mimetype, ptt } = media?.node ?? {};
    const flags = {
      raw: messagePath(message),
      source,
      keyViewOnce: key.isViewOnce === true,
      authorKnown: Boolean(authors.length),
      directPath: Boolean(directPath),
      validPath: validPath(directPath),
      mediaKey: Boolean(mediaKey?.length),
      validKeyLength: mediaKey instanceof Uint8Array && mediaKey.length === 32,
    };
    const reference =
      live &&
      authors.length &&
      flagged &&
      ["image", "video", "audio"].includes(media?.kind) &&
      flags.validPath &&
      flags.validKeyLength &&
      directPath.length <= 4096
        ? {
            directPath,
            mediaKey: Buffer.from(mediaKey),
            ptt: ptt === true,
            mimetype:
              typeof mimetype === "string" ? mimetype.slice(0, 128) : undefined,
          }
        : undefined;
    if (prior && !reference && prior.flags.source === "notify") return;
    this.#entries.set(id, {
      authors,
      kind: media?.kind,
      flags,
      reference,
      complete: Boolean(reference),
    });
    prior?.wake?.();
  }

  async resolve(chat, quoted, senderIds, signal, timeoutMs) {
    if (!quoted?.viewOnce) return {};
    const first = this.lookup(chat, quoted, senderIds);
    if (first.reason !== "original_unavailable" || !first.own) return first;
    const media = findMedia(quoted.content);
    if (
      !media ||
      (validPath(media.node.directPath) && media.node.mediaKey?.length)
    )
      return first;

    const entry = this.#entries.get(`${chat}:${quoted.id}`);
    if (!entry || entry.wake) return first;
    signal.throwIfAborted();
    const { promise, resolve } = Promise.withResolvers();
    const timer = setTimeout(
      resolve,
      timeoutMs ? Math.min(1500, timeoutMs / 4) : 1500,
    );
    entry.wake = resolve;
    signal.addEventListener("abort", resolve, { once: true });
    try {
      await promise;
      signal.throwIfAborted();
      const result = this.lookup(chat, quoted, senderIds);
      if (result.quoted) result.reason = "late_original_received";
      return result;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", resolve);
      delete entry.wake;
    }
  }

  lookup(chat, quoted, senderIds) {
    if (!quoted) return {};
    const id = `${chat}:${quoted.id}`;
    const original = this.#entries.get(id);
    const media = findMedia(quoted.content);
    if (!original) return { reason: "original_not_observed" };
    const own =
      overlaps(original.authors, senderIds) &&
      senderIds.includes(quoted.sender);
    if (!original.authors.length)
      return { flags: original.flags, reason: "original_sender_missing" };
    if (!own && !original.authors.includes(quoted.sender))
      return { reason: "original_sender_mismatch" };
    const { flags, reference } = original;
    if (flags.source !== "notify" && flags.source !== "update")
      return { flags, reason: "original_event_ignored" };
    if (flags.keyViewOnce && !original.kind)
      return { flags, own, reason: "original_unavailable" };
    if (original.complete && !reference)
      return { flags, reason: "original_already_used" };
    if (
      !reference ||
      !quoted.viewOnce ||
      original.kind !== media?.kind ||
      (validPath(media.node.directPath) && media.node.mediaKey?.length === 32)
    )
      return { flags };
    if (!own) return { flags, denied: true };
    original.reference = undefined;
    return {
      flags,
      quoted: {
        viewOnce: true,
        content: { [`${media.kind}Message`]: reference },
      },
    };
  }
}
