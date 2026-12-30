import { readFile } from "node:fs/promises";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const split = (text) =>
  Array.from(graphemes.segment(text), ({ segment }) => segment);
const emojiKey = (glyph) => glyph.replaceAll("\uFE0F", "");
const asset = (ext) =>
  new URL(`../../assets/quote-emoji.${ext}`, import.meta.url);
let emojiAssets;

async function loadEmoji() {
  emojiAssets ??= Promise.all([
    readFile(asset("json"), "utf8"),
    readFile(asset("png")),
  ])
    .then(([index, image]) => ({
      ...JSON.parse(index),
      image: image.toString("base64"),
    }))
    .catch(() => {
      emojiAssets = undefined;
      return null;
    });
  return emojiAssets;
}

export const escapeXml = (text) =>
  text.replace(
    /[<>&"']/g,
    (char) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );

function wrap(text, cells, lines, advance) {
  const result = [];
  let line = [],
    width = 0;
  const next = () => {
    result.push(line);
    line = [];
    width = 0;
  };
  for (const word of text.split(" ")) {
    const glyphs = split(word);
    const wordWidth = glyphs.reduce((sum, glyph) => sum + advance(glyph), 0);
    if (width && width + 1 + wordWidth > cells) next();
    if (result.length === lines) break;
    if (width) {
      line.push(" ");
      width++;
    }
    for (const glyph of glyphs) {
      if (width + advance(glyph) > cells) next();
      if (result.length === lines) break;
      line.push(glyph);
      width += advance(glyph);
    }
    if (result.length === lines) break;
  }
  if (line.length) result.push(line);
  if (result.length === lines && !line.length) {
    const final = result.at(-1);
    final[final.length - 1] = "…";
  }
  return result;
}

const clean = (text) =>
  text
    .slice(0, 4000)
    .toWellFormed()
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Bidi_Control}\uFFFE\uFFFF]/gu, "")
    .trim();

export async function quoteSticker(sharp, { name, text, avatar }) {
  const label = clean(name) || "WhatsApp user";
  const message = clean(text);
  const emoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u.test(
    label + message,
  )
    ? await loadEmoji()
    : null;
  const position = (glyph) => emoji?.positions[emojiKey(glyph)];
  const advance = (glyph) => (position(glyph) ? 2 : 1);
  const lineSvg = (glyphs, y, size, color, bold = false) => {
    let x = 108,
      start = x,
      run = "",
      markup = "";
    const flush = () => {
      if (run)
        markup += `<text x="${start}" y="${y}" fill="${color}" font-size="${size}" font-weight="${bold ? 700 : 400}" xml:space="preserve">${escapeXml(run)}</text>`;
      run = "";
    };
    for (const glyph of glyphs) {
      const tile = position(glyph);
      if (tile) {
        flush();
        markup += `<svg x="${x}" y="${y - 23}" width="26" height="26" viewBox="${tile.join(" ")} 20 20" overflow="hidden"><use href="#emoji-sheet"/></svg>`;
        x += 32;
        start = x;
      } else {
        run += glyph;
        x += 16;
      }
    }
    flush();
    return markup;
  };
  const header = wrap(label, 24, 1, advance)[0];
  const lines = wrap(message, 24, 11, advance);
  const height = 84 + lines.length * 34;
  const initial = escapeXml(
    /[\p{L}\p{N}]/u.exec(label)?.[0].toUpperCase() ?? "?",
  );
  const photo =
    avatar?.length &&
    (await sharp(avatar, { limitInputPixels: 4_000_000 })
      .rotate()
      .resize(68, 68, { fit: "cover" })
      .jpeg()
      .toBuffer()
      .catch(() => undefined));
  const avatarSvg = photo
    ? `<image x="12" y="12" width="68" height="68" clip-path="url(#portrait)" href="data:image/jpeg;base64,${photo.toString("base64")}"/>`
    : `<circle cx="46" cy="46" r="34" fill="#4d48bd"/><text x="46" y="57" font-size="30" font-weight="700" fill="#ffffff" text-anchor="middle">${initial}</text>`;
  const sheet = emoji
    ? `<image id="emoji-sheet" width="${emoji.width}" height="${emoji.height}" href="data:image/png;base64,${emoji.image}"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="${height}">
    <defs><clipPath id="portrait"><circle cx="46" cy="46" r="34"/></clipPath>${sheet}</defs>
    <g font-family="monospace">
      ${avatarSvg}<rect x="92" y="10" width="412" height="${height - 20}" rx="24" fill="#1f2c34"/>
      ${lineSvg(header, 50, 24, "#a5a1ff", true)}
      ${lines.map((line, index) => lineSvg(line, 87 + index * 34, 25, "#e9edef")).join("")}
    </g>
  </svg>`;
  return sharp(Buffer.from(svg))
    .resize(512, 512, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 80 })
    .toBuffer();
}
