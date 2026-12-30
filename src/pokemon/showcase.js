// Pictures for Pokémon screens: the party and PC as a grid of cards, and one
// Pokémon on its own. The game describes what to draw; this file draws it.
import { BoundedCache } from "../core/cache.js";
import { httpBytes } from "../core/http.js";
import { clip, svgText as text } from "../economy/deck-showcase.js";
import { renderField } from "./field.js";
import { TYPE_COLORS } from "./format.js";

// Scenes come from scenes.js:
//   grid  the party, a PC page or the starters, in slot order
//   one   a single Pokémon beside its stats
//   pair  two Pokémon facing each other: challenges, trades, the daycare
//   field the battle screen (field.js)

const PANEL = "#111a2e";
const MUTED = "#94a3b8";
const color = (type) => TYPE_COLORS[type] ?? TYPE_COLORS.normal;
const hpColor = (ratio) =>
  ratio > 0.5 ? "#22c55e" : ratio > 0.2 ? "#eab308" : "#ef4444";

const TILE = { width: 276, height: 322 };
const GAP = 18;
const PAD = 20;
const HEADER = 78;
const FOOTER = 44;
const ART = 158;
const ART_TOP = 38;
// A tile without a level has no bars below, so its picture sits lower.
const lower = (mon) => (mon.level ? 0 : 24);

const svg = (width, height, body) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`,
  );
const rect = (x, y, width, height, rx, fill, extra = "") =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}" fill="${fill}" ${extra}/>`;
const backdrop = (width, height, tint) =>
  `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f172a"/><stop offset="1" stop-color="${tint}"/></linearGradient></defs>` +
  rect(0, 0, width, height, 0, "url(#bg)");
const pill = (x, y, width, height, value, fill, size, ink = "#0b1020") =>
  rect(x, y, width, height, height / 2, fill) +
  text(x + width / 2, y + height / 2 + size * 0.36, value, {
    size,
    weight: 700,
    fill: ink,
    anchor: "middle",
  });
function meter(x, y, width, height, ratio, fill) {
  const filled = Math.max(0, Math.min(1, ratio || 0)) * width;
  return (
    rect(x, y, width, height, height / 2, "#ffffff", 'fill-opacity="0.13"') +
    (filled
      ? rect(x, y, Math.max(height, filled), height, height / 2, fill)
      : "")
  );
}
// Drawn as a shape because not every server font has a star.
const star = (x, y, r) =>
  `<polygon fill="#fde047" points="${Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 ? r * 0.45 : r;
    return `${(x + Math.cos(angle) * radius).toFixed(1)},${(y + Math.sin(angle) * radius).toFixed(1)}`;
  }).join(" ")}"/>`;
const chips = (types, center, y, width, height, size) => {
  const total = types.length * width + (types.length - 1) * 8;
  return types
    .map((type, i) =>
      pill(
        center - total / 2 + i * (width + 8),
        y,
        width,
        height,
        type.toUpperCase(),
        color(type),
        size,
      ),
    )
    .join("");
};
const condition = (mon) =>
  mon.hp <= 0
    ? ["FAINTED", "#ef4444"]
    : mon.status
      ? [mon.status.toUpperCase(), "#f59e0b"]
      : mon.hp / mon.max <= 0.2
        ? ["LOW HP", "#ef4444"]
        : ["HEALTHY", "#22c55e"];
const experience = (mon) =>
  mon.xp ? `EXP ${mon.xp[0]}/${mon.xp[1]}` : "EXP MAX";

export function gridLayout(count, slots, columns) {
  const cells = Math.max(count, slots ?? 0, 1);
  columns ??= cells <= 6 ? 3 : 4;
  const rows = Math.ceil(cells / columns);
  return {
    cells,
    width: PAD * 2 + columns * TILE.width + (columns - 1) * GAP,
    height: HEADER + PAD + rows * TILE.height + (rows - 1) * GAP + FOOTER,
    position: (index) => ({
      left: PAD + (index % columns) * (TILE.width + GAP),
      top: HEADER + PAD + Math.floor(index / columns) * (TILE.height + GAP),
    }),
  };
}

function emptyTile(slot, { left, top }) {
  const { width, height } = TILE;
  const middle = left + width / 2;
  return (
    rect(
      left + 2,
      top + 2,
      width - 4,
      height - 4,
      16,
      "#ffffff",
      'fill-opacity="0.03" stroke="#ffffff" stroke-opacity="0.2" stroke-width="2" stroke-dasharray="9 8"',
    ) +
    text(left + 20, top + 33, `#${slot}`, {
      size: 17,
      weight: 700,
      opacity: 0.5,
    }) +
    text(middle, top + height / 2 + 8, "+", {
      size: 54,
      anchor: "middle",
      opacity: 0.28,
    }) +
    text(middle, top + height / 2 + 42, "Empty slot", {
      size: 17,
      anchor: "middle",
      opacity: 0.4,
    })
  );
}
// Drawn under the artwork.
function tileBack(mon, index, { left, top }) {
  const { width, height } = TILE;
  const main = color(mon.types[0]);
  return (
    rect(left, top, width, height, 18, PANEL) +
    rect(
      left + 2,
      top + 2,
      width - 4,
      height - 4,
      16,
      main,
      `fill-opacity="0.1" stroke="${mon.hp === 0 ? "#64748b" : main}" stroke-width="4"`,
    ) +
    `<radialGradient id="glow${index}"><stop offset="0" stop-color="${main}" stop-opacity="0.5"/><stop offset="1" stop-color="${main}" stop-opacity="0"/></radialGradient>` +
    `<circle cx="${left + width / 2}" cy="${top + ART_TOP + lower(mon) + ART / 2}" r="100" fill="url(#glow${index})"/>`
  );
}
// Drawn over the artwork.
function tileFront(mon, { left, top }, hasArt) {
  const { width } = TILE;
  const middle = left + width / 2;
  const hidden = hasArt
    ? ""
    : text(middle, top + ART_TOP + lower(mon) + ART / 2 + 14, `#${mon.id}`, {
        size: 38,
        weight: 700,
        anchor: "middle",
        opacity: 0.45,
      });
  const name = text(middle, top + 220 + lower(mon), clip(mon.name, 17), {
    size: 22,
    weight: 700,
    anchor: "middle",
  });
  // A species on its own has no level or health to show.
  if (!mon.level)
    return hidden + name + chips(mon.types, middle, top + 260, 100, 25, 14);
  const side = left + 18;
  const room = width - 36;
  const ratio = mon.hp / mon.max;
  const [state, stateColor] = condition(mon);
  const slot = `#${mon.slot}`;
  const level = `LV.${mon.level}`;
  const levelWidth = level.length * 11 + 14;
  return (
    pill(
      left + 12,
      top + 12,
      slot.length * 11 + 16,
      27,
      slot,
      "#050a14",
      16,
      "#ffffff",
    ) +
    pill(
      left + width - levelWidth - 12,
      top + 12,
      levelWidth,
      27,
      level,
      color(mon.types[0]),
      16,
    ) +
    hidden +
    (mon.shiny ? star(left + 28, top + 58, 12) : "") +
    name +
    chips(mon.types, middle, top + 230, 90, 21, 12) +
    text(side, top + 274, `HP ${mon.hp}/${mon.max}`, {
      size: 15,
      weight: 700,
    }) +
    text(left + width - 18, top + 274, state, {
      size: 13,
      weight: 700,
      fill: stateColor,
      anchor: "end",
    }) +
    meter(side, top + 281, room, 8, ratio, hpColor(ratio)) +
    text(side, top + 303, experience(mon), { size: 11, fill: MUTED }) +
    meter(
      side,
      top + 308,
      room,
      4,
      mon.xp ? mon.xp[0] / mon.xp[1] : 1,
      "#38bdf8",
    )
  );
}

async function artwork(sharp, data, size, faded, turned) {
  if (!data) return null;
  try {
    let image = sharp(data, { limitInputPixels: 16_000_000 }).resize(
      size,
      size,
      { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } },
    );
    if (turned) image = image.flop();
    if (faded) image = image.modulate({ saturation: 0.05, brightness: 0.6 });
    return await image.png().toBuffer();
  } catch {
    return null;
  }
}

async function renderGrid(
  sharp,
  { title, owner, note, footer, slots, columns, mons },
  arts,
) {
  const { cells, width, height, position } = gridLayout(
    mons.length,
    slots,
    columns,
  );
  const images = await Promise.all(
    mons.map((mon, i) => artwork(sharp, arts[i], ART, mon.hp <= 0)),
  );
  const under =
    backdrop(width, height, "#1e1b4b") +
    text(PAD + 4, 50, title, { size: 30, weight: 700 }) +
    text(width - PAD - 4, 36, clip(owner, 30), {
      size: 18,
      weight: 700,
      fill: "#e2e8f0",
      anchor: "end",
    }) +
    text(width - PAD - 4, 60, note, {
      size: 16,
      fill: MUTED,
      anchor: "end",
    }) +
    rect(0, HEADER - 2, width, 3, 0, "#ef4444") +
    mons.map((mon, i) => tileBack(mon, i, position(i))).join("") +
    Array.from({ length: cells - mons.length }, (_, i) =>
      slots ? emptyTile(mons.length + i + 1, position(mons.length + i)) : "",
    ).join("");
  const over =
    mons
      .map((mon, i) => tileFront(mon, position(i), Boolean(images[i])))
      .join("") +
    text(width / 2, height - 16, footer, {
      size: 16,
      fill: "#cbd5e1",
      anchor: "middle",
    });
  return sharp(svg(width, height, under))
    .composite([
      ...images.flatMap((input, i) => {
        const { left, top } = position(i);
        return input
          ? [
              {
                input,
                left: left + (TILE.width - ART) / 2,
                top: top + ART_TOP + lower(mons[i]),
              },
            ]
          : [];
      }),
      { input: svg(width, height, over), left: 0, top: 0 },
    ])
    .jpeg({ quality: 86 })
    .toBuffer();
}

async function renderPair(sharp, { title, middle, mons }, arts) {
  const width = 900,
    height = 520,
    half = width / 2,
    size = 270,
    room = 340;
  const images = await Promise.all(
    // Official artwork faces left, so the left one is turned around.
    mons.map((mon, i) => artwork(sharp, arts[i], size, mon.hp <= 0, !i)),
  );
  const [one, two] = mons.map((mon) => color(mon.types[0]));
  const under =
    `<defs>${[one, two]
      .map(
        (tint, i) =>
          `<radialGradient id="glow${i}"><stop offset="0" stop-color="${tint}" stop-opacity="0.6"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></radialGradient>`,
      )
      .join("")}</defs>` +
    rect(0, 0, width, height, 0, "#0b1224") +
    `<polygon points="0,0 ${half + 60},0 ${half - 60},${height} 0,${height}" fill="${one}" fill-opacity="0.2"/>` +
    `<polygon points="${half + 60},0 ${width},0 ${width},${height} ${half - 60},${height}" fill="${two}" fill-opacity="0.2"/>` +
    `<line x1="${half + 60}" y1="0" x2="${half - 60}" y2="${height}" stroke="#ffffff" stroke-opacity="0.35" stroke-width="3"/>` +
    mons
      .map(
        (mon, i) =>
          `<circle cx="${half * i + half / 2}" cy="205" r="170" fill="url(#glow${i})"/>`,
      )
      .join("");
  const badge = middle.length > 2 ? 24 : 34;
  const over =
    rect(half - 210, 14, 420, 38, 19, "#050a14", 'fill-opacity="0.8"') +
    text(half, 40, clip(title, 30), {
      size: 20,
      weight: 700,
      anchor: "middle",
    }) +
    `<circle cx="${half}" cy="215" r="42" fill="#ef4444" stroke="#ffffff" stroke-width="4"/>` +
    text(half, 215 + badge * 0.36, middle, {
      size: badge,
      weight: 700,
      anchor: "middle",
    }) +
    mons
      .map((mon, i) => {
        const center = half * i + half / 2;
        const x = center - room / 2;
        const ratio = mon.hp / mon.max;
        const [state, stateColor] = condition(mon);
        const name = clip(mon.name, 18);
        return (
          (images[i]
            ? ""
            : text(center, 225, `#${mon.id}`, {
                size: 60,
                weight: 700,
                anchor: "middle",
                opacity: 0.5,
              })) +
          (mon.shiny ? star(center + 130, 100, 16) : "") +
          text(center, 378, name, {
            size: name.length > 13 ? 26 : 32,
            weight: 700,
            anchor: "middle",
          }) +
          chips(mon.types, center, 392, 104, 25, 14) +
          text(x, 452, `Lv.${mon.level}`, { size: 20, weight: 700 }) +
          text(center, 452, `HP ${mon.hp}/${mon.max}`, {
            size: 18,
            weight: 700,
            anchor: "middle",
          }) +
          text(x + room, 452, state, {
            size: 15,
            weight: 700,
            fill: stateColor,
            anchor: "end",
          }) +
          meter(x, 466, room, 14, ratio, hpColor(ratio))
        );
      })
      .join("");
  return sharp(svg(width, height, under))
    .composite([
      ...images.flatMap((input, i) =>
        input ? [{ input, left: half * i + half / 2 - size / 2, top: 72 }] : [],
      ),
      { input: svg(width, height, over), left: 0, top: 0 },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();
}

const STATS = ["HP", "Attack", "Defense", "Sp. Atk", "Sp. Def", "Speed"];
async function renderOne(sharp, { title, mons: [mon] }, [data]) {
  const width = 900,
    height = 500,
    size = 380,
    x = 440,
    room = width - x - 40;
  const main = color(mon.types[0]);
  const image = await artwork(sharp, data, size, mon.hp <= 0);
  const number = `#${String(mon.id).padStart(4, "0")}`;
  const under =
    backdrop(width, height, main) +
    rect(0, 0, width, height, 0, "#0b1020", 'fill-opacity="0.55"') +
    `<radialGradient id="glow"><stop offset="0" stop-color="${main}" stop-opacity="0.65"/><stop offset="1" stop-color="${main}" stop-opacity="0"/></radialGradient>` +
    `<circle cx="225" cy="255" r="225" fill="url(#glow)"/>` +
    (image
      ? ""
      : text(225, 285, number, {
          size: 72,
          weight: 700,
          anchor: "middle",
          opacity: 0.5,
        }));
  const name = clip(mon.name, 18);
  const nameSize = name.length > 12 ? 36 : 46;
  let over =
    text(x, 66, `${clip(title, 26)} · ${number}`, {
      size: 20,
      weight: 700,
      fill: "#e2e8f0",
    }) +
    text(x, 116, name, { size: nameSize, weight: 700 }) +
    (mon.shiny ? star(width - 58, 60, 20) : "") +
    mon.types
      .map((type, i) =>
        pill(x + i * 128, 138, 118, 30, type.toUpperCase(), color(type), 16),
      )
      .join("");
  let y = 214;
  if (mon.level) {
    const ratio = mon.hp / mon.max;
    const [state, stateColor] = condition(mon);
    over +=
      text(x, y, `Lv.${mon.level}`, { size: 24, weight: 700 }) +
      text(x + 90, y, `HP ${mon.hp}/${mon.max}`, { size: 20, weight: 700 }) +
      text(x + room, y, state, {
        size: 17,
        weight: 700,
        fill: stateColor,
        anchor: "end",
      }) +
      meter(x, y + 14, room, 14, ratio, hpColor(ratio));
    y += 62;
  }
  const highest = Math.max(...mon.stats, mon.level ? 1 : 180);
  over += mon.stats
    .map((value, i) => {
      const line = y + i * 34;
      return (
        text(x, line, STATS[i], { size: 18, fill: "#cbd5e1" }) +
        text(x + 128, line, String(value), {
          size: 18,
          weight: 700,
          anchor: "end",
        }) +
        meter(x + 146, line - 11, room - 146, 10, value / highest, main)
      );
    })
    .join("");
  return sharp(svg(width, height, under))
    .composite([
      ...(image ? [{ input: image, left: 225 - size / 2, top: 65 }] : []),
      { input: svg(width, height, over), left: 0, top: 0 },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();
}

const SOURCES = [
  "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon",
  "https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon",
];

export class PokemonArt {
  constructor({ bytes = httpBytes, now = Date.now } = {}) {
    this.bytes = bytes;
    this.images = new BoundedCache(200, 7 * 86_400_000, now);
    // Battle sprites are a few hundred bytes each.
    this.sprites = new BoundedCache(600, 7 * 86_400_000, now);
    this.sources = SOURCES;
  }
  // One picture from PokéAPI's public sprites, made ready by `prepare`, or
  // undefined when neither host has it. Scenes are then drawn without it.
  async load(path, prepare, signal) {
    for (const source of [...this.sources]) {
      try {
        const data = await this.bytes(`${source}/${path}`, {
          signal,
          timeout: 3500,
          hosts: [new URL(source).hostname],
          max: 2_000_000,
        });
        const { default: sharp } = await import("sharp");
        return await prepare(sharp(data, { limitInputPixels: 16_000_000 }));
      } catch (error) {
        if (signal?.aborted) return undefined;
        // Some networks block one of the hosts: try the other one first from
        // now on. A missing picture says nothing about the host.
        if (error.code !== "HTTP_STATUS" && this.sources[0] === source)
          this.sources = [...this.sources.slice(1), source];
      }
    }
    return undefined;
  }
  async art(id, shiny, signal) {
    const key = `${id}:${Boolean(shiny)}`;
    const cached = this.images.get(key);
    if (cached) return cached;
    const image = await this.load(
      `other/official-artwork/${shiny ? "shiny/" : ""}${id}.png`,
      (picture) =>
        picture
          .resize(400, 400, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 88 })
          .toBuffer(),
      signal,
    );
    if (image) return this.images.set(key, image);
    return shiny ? this.art(id, false, signal) : undefined;
  }
  // A Pokémon on the battlefield, from behind or from the front. Without that
  // sprite, the front one and then the artwork take its place.
  async sprite({ id, shiny }, back, signal) {
    for (const path of [
      ...(back ? [...(shiny ? ["back/shiny/"] : []), "back/"] : []),
      ...(shiny ? ["shiny/"] : []),
      "",
    ]) {
      const key = `${path}${id}`;
      const data =
        this.sprites.get(key) ??
        (await this.load(
          `${key}.png`,
          // Empty edges are cut off, so the feet touch the ground.
          (picture) => picture.trim({ threshold: 1 }).png().toBuffer(),
          signal,
        ));
      if (data) {
        this.sprites.set(key, data);
        return { data, pixels: true, front: !path.startsWith("back/") };
      }
      if (signal?.aborted) return undefined;
    }
    const data = await this.art(id, shiny, signal);
    return data && { data, pixels: false, front: true };
  }
  async render(scene, signal) {
    // Leaves time to send the reply without artwork if the hosts are slow.
    const limit = AbortSignal.timeout(8000);
    const deadline = signal ? AbortSignal.any([signal, limit]) : limit;
    const pending = new Map();
    const arts = await Promise.all(
      scene.mons.map((mon, i) => {
        if (scene.kind === "field") return this.sprite(mon, !i, deadline);
        const { id, shiny } = mon;
        const key = `${id}:${Boolean(shiny)}`;
        if (!pending.has(key)) pending.set(key, this.art(id, shiny, deadline));
        return pending.get(key);
      }),
    );
    signal?.throwIfAborted();
    const { default: sharp } = await import("sharp");
    const draw = {
      grid: renderGrid,
      one: renderOne,
      pair: renderPair,
      field: renderField,
    }[scene.kind];
    return draw(sharp, scene, arts);
  }
}
