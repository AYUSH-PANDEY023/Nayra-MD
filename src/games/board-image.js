import sharp from "sharp";
import { chessPosition } from "./board.js";

const PIECES = {
  p: '<circle cx="24" cy="12" r="6"/><path d="M20 19h8l3 14H17zM15 34h18v5H15z"/>',
  r: '<path d="M13 7h6v7h5V7h5v7h6V7h2v12l-6 4v11H17V23l-6-4V7zM14 34h20v5H14z"/>',
  n: '<path d="M15 34c0-10 12-8 12-18l-8 7-7-4 8-11 2-5 6 4c10 8 7 18 7 27zM14 34h22v5H14z"/><circle cx="25" cy="12" r="1" fill="#d18a38"/>',
  b: '<path d="M24 4c-10 9-11 16-3 20l-5 10h16l-5-10c8-4 7-11-3-20zM14 34h20v5H14z"/><path d="m25 10-5 7" fill="none"/>',
  q: '<path d="m12 13 5 18h14l5-18-9 7-3-11-4 11zM15 31h18v8H15z"/><circle cx="12" cy="10" r="3"/><circle cx="24" cy="6" r="3"/><circle cx="36" cy="10" r="3"/>',
  k: '<path d="M22 3h4v5h5v4h-5v5h-4v-5h-5V8h5zM24 19c-11-8-17 3-9 11l2 4h14l2-4c8-8 2-19-9-11zM14 34h20v5H14z"/>',
};

export async function renderBoard(game) {
  if (game.kind === "connect4") {
    const discs = game.cells.map(
      (value, i) =>
        `<circle cx="${50 + (i % 7) * 66}" cy="${65 + Math.floor(i / 7) * 66}" r="24" fill="${value === null ? "#162743" : ["#ff7776", "#ffd36d"][value]}"/>`,
    );
    const labels = Array.from(
      { length: 7 },
      (_, i) => `<text x="${50 + i * 66}" y="29">${i + 1}</text>`,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="496" height="435"><rect width="100%" height="100%" rx="16" fill="#254b88"/><g font-family="sans-serif" font-size="19" text-anchor="middle" fill="#ffffff">${labels.join("")}${discs.join("")}</g></svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
  }
  const chess = game.kind === "chess";
  const count = chess ? 8 : 3,
    cell = chess ? 64 : 144,
    pad = 34;
  const width = count * cell + pad * 2;
  const pieces = chess ? chessPosition(game).board() : null;
  const cells = [];
  for (let r = 0; r < count; r++)
    for (let c = 0; c < count; c++) {
      const x = pad + c * cell,
        y = pad + r * cell;
      cells.push(
        `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${(r + c) % 2 ? "#77968a" : "#e3eadd"}"/>`,
      );
      if (chess) {
        const p = pieces[r][c];
        if (p)
          cells.push(
            `<g transform="translate(${x},${y + 2}) scale(1.33)" stroke="${p.color === "w" ? "#263340" : "#edf1e8"}" stroke-width="1.5" stroke-linejoin="round" fill="${p.color === "w" ? "#faf9ec" : "#1b2935"}">${PIECES[p.type]}</g>`,
          );
      } else {
        const value = game.cells[r * 3 + c];
        if (value === 0)
          cells.push(
            `<path d="m${x + 36} ${y + 36} 72 72m0-72-72 72" stroke="#3047ac" stroke-width="13" stroke-linecap="round"/>`,
          );
        else if (value === 1)
          cells.push(
            `<circle cx="${x + 72}" cy="${y + 72}" r="45" fill="none" stroke="#9b2944" stroke-width="13"/>`,
          );
      }
    }
  for (let i = 0; i < count; i++) {
    cells.push(
      `<text x="${pad + i * cell + cell / 2}" y="${width - 10}">${chess ? "abcdefgh"[i] : i + 1}</text><text x="16" y="${pad + i * cell + cell / 2 + 6}">${chess ? 8 - i : "abc"[i]}</text>`,
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width}"><rect width="100%" height="100%" rx="12" fill="#15212e"/><g font-family="sans-serif" font-size="20" text-anchor="middle" fill="#e8edf5">${cells.join("")}</g></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
