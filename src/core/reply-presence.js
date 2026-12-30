import { setTimeout as delay } from "node:timers/promises";

function audioReply(content) {
  return (
    content?.audio ||
    (content?.document &&
      (/^audio\//i.test(content.mimetype ?? "") ||
        /\.(mp3|m4a|aac|wav|opus|ogg|flac)$/i.test(content.fileName ?? "")))
  );
}

export function replyPresence(socket, chat, enabled, logger) {
  let current, since;
  const available = enabled && typeof socket?.sendPresenceUpdate === "function";
  async function update(state) {
    let timer;
    try {
      await Promise.race([
        socket.sendPresenceUpdate(state, chat),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Presence timeout")), 1000);
        }),
      ]);
      return true;
    } catch (err) {
      logger.warn({ err, reason: state }, "automation_failed");
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  async function start(state = "composing") {
    if (!available) return;
    current = state;
    since = (await update(state)) ? performance.now() : null;
  }
  return {
    start,
    async before(content, signal) {
      if (!available || content?.delete || content?.react) return;
      const state = audioReply(content) ? "recording" : "composing";
      if (
        current !== state ||
        since === undefined ||
        (since !== null && performance.now() - since > 5000)
      )
        await start(state);
      const remaining = since === null ? 0 : 450 - (performance.now() - since);
      since = undefined;
      if (remaining > 0) await delay(remaining, undefined, { signal });
    },
    async stop() {
      if (current) await update("paused");
    },
  };
}
