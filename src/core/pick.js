// Lets people choose something from a list by its number or name, never by an
// internal ID. A number stays the same until its row closes, so one read from
// an older list can't point at something else. Buttons still use IDs, which
// people don't see.
import { CommandError } from "./moderation.js";

const fail = (text) => {
  throw new CommandError(text);
};
export const plain = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
// What the player typed, safe to repeat in a reply.
export const quoted = (value) =>
  `"${String(value ?? "")
    .replace(/[\p{Cc}\p{Bidi_Control}*_~`]/gu, "")
    .trim()
    .slice(0, 40)}"`;

// Rows whose name is what was typed, or else contain it.
export function named(rows, value, name) {
  const text = plain(value);
  if (!text) return [];
  const exact = rows.filter((row) => plain(name(row)) === text);
  return exact.length || text.length < 2
    ? exact
    : rows.filter((row) => plain(name(row)).includes(text));
}

// Gives every row in a shared list its short number and saves new ones.
export async function numbered(tx, key, rows) {
  const missing = rows.filter((row) => !row.no);
  if (!missing.length) return rows;
  const used = new Set(rows.map((row) => row.no).filter(Boolean));
  let last = (await tx.get(`${key}-number`)) ?? 0;
  for (const row of missing) {
    // Counts on from the last number used, so one isn't reused straight away.
    do last = (last % 999) + 1;
    while (used.has(last));
    row.no = last;
    used.add(last);
  }
  tx.set(`${key}-number`, last);
  tx.set(key, rows);
  return rows;
}

// The row a player typed the number or name of, or undefined.
export function pickRow(rows, value, name) {
  const text = plain(value).replace(/^#/, "");
  if (!text) return undefined;
  const direct = rows.find((row) => row.id === text || String(row.no) === text);
  if (direct) return direct;
  if (/^\d+$/.test(text)) return undefined;
  const matches = named(rows, text, name);
  if (matches.length > 1)
    fail(
      `${matches.length} of them match ${quoted(value)}. Use the number:\n\n${matches
        .slice(0, 8)
        .map((row) => `${row.no}. *${name(row)}*`)
        .join("\n")}`,
    );
  return matches[0];
}
