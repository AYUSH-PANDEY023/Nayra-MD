import { createHash } from "node:crypto";

const day = 86_400_000;
const weekMs = 7 * day;
export const rankingWeeks = 8;
export const rankingWeek = (now) => Math.floor((now + 3 * day) / weekMs);
export const rankingPeriod = (week) => ({
  start: week * weekMs - 3 * day,
  end: (week + 1) * weekMs - 3 * day,
});
export const rankingGroup = (chat) =>
  /^\d{5,30}(?:-\d{1,20})?@g\.us$/.test(chat ?? "");
export const rankingPlayer = (actor) =>
  /^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(actor ?? "");
export const rankingKey = (chat, week, category) =>
  `w:${category}:${createHash("sha256").update(chat).digest("hex")}:${week % rankingWeeks}`;

export function applyRanking(board, week, deltas, merge) {
  if (board && board.week > week) return board;
  if (board?.week !== week) board = { week, players: {}, limited: false };
  let size = Object.keys(board.players).length;
  for (const [actor, delta] of deltas) {
    if (!rankingPlayer(actor)) continue;
    if (!Object.hasOwn(board.players, actor)) {
      if (size >= 2048) {
        board.limited = true;
        continue;
      }
      size++;
    }
    board.players[actor] = merge(board.players[actor], delta);
  }
  return board;
}

export async function recordRanking(tx, chat, now, category, deltas, merge) {
  if (!rankingGroup(chat)) return;
  const week = rankingWeek(now);
  const key = rankingKey(chat, week, category);
  tx.set(key, applyRanking(await tx.get(key), week, deltas, merge));
}

export function rankedRows(board, week, compare, limit = 20) {
  if (board?.week !== week) return { rows: [], limited: false };
  return {
    rows: Object.entries(board.players)
      .map(([actor, value]) => ({ actor, ...value }))
      .sort((a, b) => compare(a, b) || a.actor.localeCompare(b.actor))
      .slice(0, limit),
    limited: board.limited,
  };
}
