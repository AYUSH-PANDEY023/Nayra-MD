// Draws a Solitaire board as a picture: the pile and the open card, the four
// home piles, and seven numbered columns. Ranks and suits are drawn as shapes,
// so they look the same whatever fonts the host has.
import sharp from "sharp";
import { svgText } from "../economy/deck-showcase.js";
import { rank, suit } from "./solitaire-rules.js";

const GLYPHS = {
  0: "M4 2H12L15 6V20L12 24H4L1 20V6Z",
  1: "M4 7L9 2V24M4 24H14",
  2: "M1 7V5L4 2H12L15 5V9L1 24H15",
  3: "M1 3H12L15 6V9L10 13L15 16V20L12 24H1M6 13H10",
  4: "M12 24V2L1 17H16",
  5: "M15 2H2V12H12L15 15V21L12 24H2",
  6: "M14 2H5L1 7V20L5 24H12L15 20V15L12 12H1",
  7: "M1 2H15L5 24",
  8: "M4 2H12L15 6V9L11 13L15 17V21L12 24H4L1 21V17L5 13L1 9V6ZM5 13H11",
  9: "M15 14H4L1 10V6L4 2H12L15 6V20L11 24H2",
  A: "M0 24L8 2L16 24M3 16H13",
  J: "M2 2H16M12 2V19L8 24H3L0 20",
  Q: "M4 2H12L15 6V19L11 23H4L1 19V6ZM9 17L17 26",
  K: "M1 2V24M15 2L2 14L16 24",
};
function lettering(text, x, y, scale, color, width) {
  return `<g transform="translate(${x},${y}) scale(${scale})" stroke="${color}" fill="none" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${[...text].map((c, i) => `<path transform="translate(${i * 21},0)" d="${GLYPHS[c] ?? ""}"/>`).join("")}</g>`;
}
function symbol(s, x, y, size, color) {
  const paths = [
    '<path d="M16 1C13 7 3 11 3 19C3 26 11 28 16 22C21 28 29 26 29 19C29 11 19 7 16 1ZM14 21L10 31H22L18 21Z"/>',
    '<path d="M16 29C12 24 2 17 2 10C2 1 12 0 16 7C20 0 30 1 30 10C30 17 20 24 16 29Z"/>',
    '<circle cx="16" cy="9" r="8"/><circle cx="8" cy="19" r="8"/><circle cx="24" cy="19" r="8"/><circle cx="16" cy="17" r="4"/><path d="M14 18L10 31H22L18 18Z"/>',
    '<path d="M16 1L30 16L16 31L2 16Z"/>',
  ];
  return `<g transform="translate(${x},${y}) scale(${size / 32})" fill="${color}">${paths[s]}</g>`;
}
const INK = "#14231f",
  RED = "#c02440",
  GOLD = "#f2c14e",
  PAPER = "#fdfcf7";
const W = 156,
  H = 218,
  LEFT = 34,
  STEP = 176;
const LETTERS = ["A", 2, 3, 4, 5, 6, 7, 8, 9, "10", "J", "Q", "K"].map(String);

// A place without a card. A home pile shows its suit, the pile an arrow.
function slot(x, y, inside = "") {
  return `<rect x="${x + 1}" y="${y + 1}" width="${W - 2}" height="${H - 2}" rx="14" fill="#ffffff" fill-opacity="0.05" stroke="#ffffff" stroke-opacity="0.28" stroke-width="2.5" stroke-dasharray="9 8"/>${inside}`;
}
function backOf(x, y) {
  return `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="14" fill="#e9dcc0"/><rect x="${x + 6}" y="${y + 6}" width="${W - 12}" height="${H - 12}" rx="9" fill="#8f2f45"/><rect x="${x + 6}" y="${y + 6}" width="${W - 12}" height="${H - 12}" rx="9" fill="url(#weave)"/><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="14" fill="none" stroke="#0b2a21" stroke-width="2"/>`;
}
// `covered` cards only show their top edge, so they skip the big suit.
function card(
  value,
  x,
  y,
  { highlight = false, covered = false, fanned = false } = {},
) {
  const color = suit(value) % 2 ? RED : INK;
  const text = LETTERS[rank(value) - 1];
  return (
    `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="14" fill="${PAPER}" stroke="${highlight ? GOLD : "#0b2a21"}" stroke-width="${highlight ? 7 : 2}"/>` +
    lettering(text, x + 14, y + 11, 1.85, color, 3) +
    // Beside a fanned card's neighbour only its left edge is visible.
    (fanned
      ? symbol(suit(value), x + 13, y + 68, 34, color)
      : symbol(suit(value), x + W - 56, y + 11, 44, color)) +
    (covered ? "" : symbol(suit(value), x + 32, y + 92, 92, color))
  );
}
export function solitaireSvg(b) {
  if (
    !b ||
    ![b.stock, b.wasteCount, b.actions, b.revision, b.redeals].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    b.stock > 52 ||
    b.wasteCount > 52 ||
    !/^[a-f0-9]{16}$/.test(b.id ?? "") ||
    typeof b.label !== "string" ||
    b.label.length > 64 ||
    !["active", "won", "abandoned", "expired"].includes(b.status) ||
    ![1, 3].includes(b.mode) ||
    !Array.isArray(b.tableau) ||
    b.tableau.length !== 7 ||
    !Array.isArray(b.foundations) ||
    b.foundations.length !== 4 ||
    !Array.isArray(b.waste) ||
    b.waste.length > 3
  )
    throw new Error("Invalid public Solitaire board");
  for (const t of b.tableau) {
    if (
      !Array.isArray(t.cards) ||
      t.cards.length > 19 ||
      !Number.isInteger(t.hidden) ||
      t.hidden < 0 ||
      t.hidden > 6 ||
      t.hidden > Math.max(0, t.cards.length - 1) ||
      t.cards.some((c, i) =>
        i < t.hidden ? c !== null : !Number.isInteger(c) || c < 0 || c > 51,
      )
    )
      throw new Error("Unsafe public Solitaire column");
  }
  if (
    b.waste.some((c) => !Number.isInteger(c) || c < 0 || c > 51) ||
    b.foundations.some(
      (f) =>
        !Number.isInteger(f.count) ||
        f.count < 0 ||
        f.count > 13 ||
        (f.top !== null &&
          (!Number.isInteger(f.top) || f.top < 0 || f.top > 51)),
    )
  )
    throw new Error("Unsafe public Solitaire cards");
  if (
    b.stock +
      b.wasteCount +
      b.foundations.reduce((n, f) => n + f.count, 0) +
      b.tableau.reduce((n, t) => n + t.cards.length, 0) !==
    52
  )
    throw new Error("Invalid public Solitaire card count");
  const width = LEFT * 2 + STEP * 6 + W;
  const at = (i) => LEFT + i * STEP;
  const to = b.status === "active" ? b.last?.to : undefined;
  const home = b.foundations.reduce((n, f) => n + f.count, 0);
  const TOP = 92,
    TABLE = TOP + H + 62;
  // Long columns are squeezed, so the picture never gets much taller than wide.
  const room = 720;
  const steps = b.tableau.map((t) => {
    const open = t.cards.length - t.hidden - 1;
    return {
      hidden: 18,
      open:
        open > 0
          ? Math.min(66, Math.floor((room - H - t.hidden * 18) / open))
          : 0,
    };
  });
  const depths = b.tableau.map(
    (t, i) =>
      t.hidden * steps[i].hidden +
      Math.max(0, t.cards.length - t.hidden - 1) * steps[i].open +
      H,
  );
  const height = TABLE + Math.max(480, ...depths) + 34;
  const parts = [
    `<defs><radialGradient id="felt" cx="50%" cy="38%" r="80%"><stop offset="0" stop-color="#1c6b50"/><stop offset="1" stop-color="#0d3a2c"/></radialGradient><pattern id="weave" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M0 9L9 0L18 9L9 18Z" fill="none" stroke="#f3d9b0" stroke-opacity="0.55" stroke-width="2"/></pattern></defs>`,
    `<rect width="100%" height="100%" fill="url(#felt)"/>`,
    svgText(LEFT, 56, `${b.label.slice(0, 24)}`, { size: 34, weight: 700 }),
    svgText(
      width - LEFT,
      56,
      `Draw ${b.mode}  ·  ${home}/52 home  ·  ${b.actions} ${b.actions === 1 ? "move" : "moves"}`,
      { size: 28, fill: "#d5e8dd", anchor: "end" },
    ),
  ];
  parts.push(
    b.stock
      ? backOf(at(0), TOP)
      : slot(
          at(0),
          TOP,
          b.wasteCount
            ? `<path transform="translate(${at(0) + 46},${TOP + 77}) scale(2)" d="M28 10A14 14 0 1 0 30 20M30 2V11H21" fill="none" stroke="#d5e8dd" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
            : "",
        ),
    b.stock
      ? `<rect x="${at(0) + W / 2 - 34}" y="${TOP + H / 2 - 24}" width="68" height="48" rx="24" fill="#0b2a21"/>${svgText(at(0) + W / 2, TOP + H / 2 + 10, String(b.stock), { size: 28, weight: 700, anchor: "middle" })}`
      : "",
  );
  if (!b.waste.length) parts.push(slot(at(1), TOP));
  b.waste.forEach((value, i) => {
    const last = i === b.waste.length - 1;
    parts.push(
      card(value, at(1) + i * 58, TOP, {
        highlight: last && to === "W",
        covered: !last,
        fanned: !last,
      }),
    );
  });
  b.foundations.forEach((f, i) =>
    parts.push(
      f.top === null
        ? slot(
            at(i + 3),
            TOP,
            `<g fill-opacity="0.35">${symbol(i, at(i + 3) + 42, TOP + 73, 72, "#ffffff")}</g>`,
          )
        : card(f.top, at(i + 3), TOP, { highlight: to === `F${i + 1}` }),
    ),
  );
  b.tableau.forEach((t, i) => {
    const x = at(i);
    parts.push(
      `<circle cx="${x + W / 2}" cy="${TABLE - 24}" r="17" fill="#0b2a21"/>`,
      svgText(x + W / 2, TABLE - 15, String(i + 1), {
        size: 24,
        weight: 700,
        anchor: "middle",
      }),
    );
    if (!t.cards.length) parts.push(slot(x, TABLE));
    let y = TABLE;
    t.cards.forEach((value, n) => {
      const last = n === t.cards.length - 1;
      parts.push(
        value === null
          ? backOf(x, y)
          : card(value, x, y, {
              highlight: last && to === `T${i + 1}`,
              covered: !last,
            }),
      );
      y += n < t.hidden ? steps[i].hidden : steps[i].open;
    });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join("")}</svg>`;
}
let active = false;
const waiting = [];
async function drain() {
  if (active || !waiting.length) return;
  active = true;
  const job = waiting.shift();
  job.signal?.removeEventListener("abort", job.abort);
  try {
    job.signal?.throwIfAborted();
    const svg = solitaireSvg(job.board);
    const buffer = await sharp(Buffer.from(svg), {
      limitInputPixels: 3_000_000,
    })
      .png({ compressionLevel: 9, palette: true, colors: 64 })
      .toBuffer();
    job.signal?.throwIfAborted();
    job.resolve(buffer);
  } catch (err) {
    job.reject(err);
  } finally {
    active = false;
    void drain();
  }
}
export function renderSolitaire(board, { signal } = {}) {
  signal?.throwIfAborted();
  if (active && waiting.length >= 4)
    return Promise.reject(new Error("Solitaire renderer busy"));
  return new Promise((resolve, reject) => {
    const job = {
      board,
      signal,
      resolve,
      reject,
    };
    job.abort = () => {
      const i = waiting.indexOf(job);
      if (i >= 0) {
        waiting.splice(i, 1);
        signal.removeEventListener("abort", job.abort);
        reject(signal.reason);
      }
    };
    waiting.push(job);
    signal?.addEventListener("abort", job.abort, { once: true });
    void drain();
  });
}
