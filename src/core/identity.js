import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { tag, userJid, userIds } from "./jid.js";
export { tag, userJid, userIds, contactIds, overlaps } from "./jid.js";

export const displayName = (name) =>
  typeof name === "string"
    ? name
        .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
        .trim()
        .slice(0, 128)
        .toWellFormed()
    : "";

export async function resolveIds(socket, ids) {
  const result = userIds(...ids);
  for (const id of [...result]) {
    const mapping = socket.signalRepository?.lidMapping;
    const mapped = userJid(
      await (id.endsWith("@lid")
        ? mapping?.getPNForLID?.(id)
        : mapping?.getLIDForPN?.(id)),
    );
    if (mapped && !result.includes(mapped)) result.push(mapped);
  }
  return result;
}

// Makes every "@number" in an outgoing message a real tag. `known` lists people
// the message may name (the sender and whoever they tagged or quoted), so
// repeating their words keeps the tags. Groups that hide phone numbers address
// members by hidden ID (`lid`); a phone-number tag there would show the number.
export async function linkTags(socket, content, { known = [], lid } = {}) {
  const field = ["text", "caption"].find(
    (name) => typeof content?.[name] === "string",
  );
  if (!field || !content[field].includes("@")) return content;
  let text = content[field];
  const pattern = (id) => new RegExp(`(?<!\\w)${tag(id)}(?!\\d)`, "g");
  const mentions = userIds(...(content.mentions ?? []));
  for (const id of userIds(...known))
    if (!mentions.includes(id) && pattern(id).test(text)) mentions.push(id);
  if (lid)
    for (const [index, id] of mentions.entries()) {
      if (id.endsWith("@lid") || !pattern(id).test(text)) continue;
      const hidden = (await resolveIds(socket, [id]).catch(() => [])).find(
        (value) => value.endsWith("@lid"),
      );
      if (!hidden) continue;
      text = text.replace(pattern(id), tag(hidden));
      mentions[index] = hidden;
    }
  return mentions.length
    ? { ...content, [field]: text, mentions: [...new Set(mentions)] }
    : content;
}

export function messageContext(content) {
  return Object.values(content ?? {}).find((value) => value?.contextInfo)
    ?.contextInfo;
}

export function messageDetails(message, chat) {
  const content = normalizeMessageContent(message.message);
  const info = messageContext(content);
  const quotedContent = normalizeMessageContent(info?.quotedMessage);
  const quotedSender = userJid(info?.participant);
  const quoted =
    info?.stanzaId &&
    quotedSender &&
    (!info.remoteJid || info.remoteJid === chat)
      ? {
          id: info.stanzaId,
          sender: quotedSender,
          content: quotedContent,
          text:
            messageText(quotedContent) ||
            quotedContent?.documentMessage?.caption ||
            "",
          viewOnce: isViewOnce(info.quotedMessage),
          transient: isTransient(info.quotedMessage),
        }
      : null;
  return {
    content,
    quoted,
    mentions: userIds(...(info?.mentionedJid ?? []).slice(0, 1024)),
    // "@all" / "@everyone" style mentions, or tagging many people at once.
    massMention: Boolean(
      info?.groupMentions?.length ||
      info?.nonJidMentions ||
      (info?.mentionedJid?.length ?? 0) >= 5 ||
      /(^|\s)@(all|everyone)\b/i.test(messageText(content)),
    ),
  };
}

export function isViewOnce(content) {
  for (let depth = 0; content && depth < 6; depth++) {
    if (
      content.viewOnceMessage ||
      content.viewOnceMessageV2 ||
      content.viewOnceMessageV2Extension ||
      content.imageMessage?.viewOnce ||
      content.videoMessage?.viewOnce ||
      content.audioMessage?.viewOnce
    )
      return true;
    content =
      content.ephemeralMessage?.message ??
      content.documentWithCaptionMessage?.message ??
      content.deviceSentMessage?.message;
  }
  return false;
}

export function messageText(content) {
  return (
    content?.conversation ??
    content?.extendedTextMessage?.text ??
    content?.imageMessage?.caption ??
    content?.videoMessage?.caption ??
    ""
  );
}

// The disappearing-messages timer (seconds) of the chat a message came from,
// or 0. Replies use it so they disappear on the same schedule.
export function messageExpiration(message) {
  const seconds = Number(
    messageContext(normalizeMessageContent(message?.message))?.expiration,
  );
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 0;
}

export function isTransient(content) {
  for (let depth = 0; content && depth < 6; depth++) {
    if (
      content.ephemeralMessage ||
      content.viewOnceMessage ||
      content.viewOnceMessageV2 ||
      content.viewOnceMessageV2Extension ||
      content.imageMessage?.viewOnce ||
      content.videoMessage?.viewOnce ||
      content.audioMessage?.viewOnce ||
      Object.values(content).some((value) => value?.contextInfo?.expiration > 0)
    )
      return true;
    content =
      content.documentWithCaptionMessage?.message ??
      content.deviceSentMessage?.message;
  }
  return false;
}
