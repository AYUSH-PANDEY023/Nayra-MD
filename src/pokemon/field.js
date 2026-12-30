// The battle screen: your Pokémon from behind at the bottom left, the other
// side at the top right, a box with each one's level and HP, and a line of text.
import { clip, svgText as text } from "../economy/deck-showcase.js";
import { TYPE_COLORS } from "./format.js";

const WIDTH = 900;
const GROUND = 408;
const HEIGHT = 520;
// Where each sprite stands: the middle of its feet and the room above them.
const SPOTS = [
  { x: 235, y: GROUND, width: 330, height: 262, scale: 4 },
  { x: 668, y: 236, width: 260, height: 214, scale: 3 },
];
const BOXES = [
  { x: 486, y: 278, width: 390, height: 118 },
  { x: 24, y: 32, width: 390, height: 92 },
];
const SIDES = ["#3b82f6", "#ef4444"];

// Sky, far scenery, ground and platform colours for each kind of place.
const PLACES = {
  grass: ["#8fd3f4", "#d9f3fb", "#7fbf6a", "#a6db84", "#6fb45b"],
  forest: ["#2f6b52", "#8fc79b", "#1f5140", "#5d9d5b", "#3f7d49"],
  cave: ["#2b2735", "#5a4f63", "#3a3345", "#7d6c67", "#5b4d50"],
  water: ["#5aa9e6", "#c9ecff", "#3c86c4", "#5cb7dd", "#e6d9a8"],
  indoor: ["#39415c", "#6d7899", "#2e3550", "#a9b2c9", "#7f8aa8"],
  sky: ["#4c6fc4", "#f3c9a8", "#8d96c9", "#d6cfc4", "#a89d95"],
};
const CONDITIONS = {
  burn: ["BRN", "#f5803e"],
  poison: ["PSN", "#b05cc4"],
  paralysis: ["PAR", "#eab308"],
  sleep: ["SLP", "#94a3b8"],
  freeze: ["FRZ", "#5cc8e8"],
};

const svg = (body) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${body}</svg>`,
  );
const rect = (x, y, width, height, rx, fill, extra = "") =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}" fill="${fill}" ${extra}/>`;
const ellipse = (x, y, rx, ry, fill, extra = "") =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;

// Hills, trees, stalactites, waves, windows or clouds behind the fight.
function scenery(place, fill) {
  const repeat = (step, draw) =>
    Array.from({ length: Math.ceil(WIDTH / step) + 1 }, (_, i) =>
      draw(i * step, i),
    ).join("");
  if (place === "forest")
    return repeat(74, (x, i) => {
      const top = 34 + (i % 3) * 26;
      return `<polygon points="${x - 58},214 ${x},${top} ${x + 58},214" fill="${fill}" fill-opacity="${0.55 + (i % 2) * 0.3}"/>`;
    });
  if (place === "cave")
    return repeat(82, (x, i) => {
      const drop = 46 + ((i * 37) % 70);
      return `<polygon points="${x - 34},0 ${x + 34},0 ${x + 4},${drop}" fill="${fill}"/><polygon points="${x},214 ${x + 82},214 ${x + 41},${176 - ((i * 23) % 40)}" fill="${fill}" fill-opacity="0.8"/>`;
    });
  if (place === "water")
    return (
      rect(0, 168, WIDTH, 60, 0, fill) +
      repeat(110, (x, i) =>
        rect(x - 20, 182 + (i % 3) * 11, 58, 4, 2, "#ffffff", 'opacity="0.35"'),
      )
    );
  if (place === "indoor")
    return (
      repeat(150, (x) =>
        rect(x + 22, 34, 106, 112, 8, "#ffffff", 'opacity="0.09"'),
      ) + rect(0, 176, WIDTH, 38, 0, fill)
    );
  if (place === "sky")
    return repeat(190, (x, i) =>
      [0, 46, 92]
        .map((shift, n) =>
          ellipse(
            x + shift,
            96 + (i % 2) * 62 - (n === 1 ? 14 : 0),
            46,
            24,
            "#ffffff",
            'opacity="0.45"',
          ),
        )
        .join(""),
    );
  return repeat(210, (x, i) =>
    ellipse(x + 40, 226, 170, 70 + (i % 3) * 18, fill, 'opacity="0.55"'),
  );
}
function background(place) {
  const [top, low, far, ground, platform] = PLACES[place];
  return (
    `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${low}"/></linearGradient>` +
    `<linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ground}"/><stop offset="1" stop-color="${platform}"/></linearGradient></defs>` +
    rect(0, 0, WIDTH, 230, 0, "url(#sky)") +
    scenery(place, far) +
    rect(0, 212, WIDTH, HEIGHT - 212, 0, "url(#ground)") +
    SPOTS.map(({ x, y }, i) => {
      const rx = i ? 172 : 226;
      const ry = i ? 32 : 40;
      return (
        ellipse(x, y - 2, rx, ry, "#000000", 'opacity="0.16"') +
        ellipse(x, y - 9, rx, ry, platform) +
        ellipse(x, y - 12, rx - 16, ry - 8, ground, 'opacity="0.75"')
      );
    }).join("")
  );
}

// Drawn, because a server's font may have no star.
const star = (x, y, r) =>
  `<polygon fill="#fde047" points="${Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 ? r * 0.45 : r;
    return `${(x + Math.cos(angle) * radius).toFixed(1)},${(y + Math.sin(angle) * radius).toFixed(1)}`;
  }).join(" ")}"/>`;
function meter(x, y, width, height, ratio, fill) {
  const filled = Math.max(0, Math.min(1, ratio || 0)) * width;
  return (
    rect(x, y, width, height, height / 2, "#ffffff", 'fill-opacity="0.18"') +
    (filled
      ? rect(x, y, Math.max(height, filled), height, height / 2, fill)
      : "")
  );
}
// One dot per team member; the fainted ones are hollow.
const team = (states, x, y) =>
  states
    .map((up, i) =>
      up
        ? `<circle cx="${x + i * 20}" cy="${y}" r="7" fill="#ef4444" stroke="#ffffff" stroke-width="2"/>`
        : `<circle cx="${x + i * 20}" cy="${y}" r="7" fill="#0b1224" stroke="#94a3b8" stroke-width="2"/>`,
    )
    .join("");

function box(mon, index, states, tone) {
  const { x, y, width, height } = BOXES[index];
  const ratio = mon.hp / mon.max;
  const name = clip(mon.name, 16);
  const [label, tint] =
    mon.hp <= 0 ? ["FAINTED", "#ef4444"] : (CONDITIONS[mon.status] ?? []);
  const size = name.length > 12 ? 22 : 26;
  const numbers = `${mon.hp}/${mon.max}`;
  return (
    rect(
      x,
      y,
      width,
      height,
      16,
      "#0b1224",
      `fill-opacity="0.9" stroke="${tone}" stroke-width="3"`,
    ) +
    (mon.shiny ? star(x + 24, y + 27, 10) : "") +
    text(x + (mon.shiny ? 42 : 20), y + 36, name, { size, weight: 700 }) +
    text(x + width - 20, y + 36, `Lv.${mon.level}`, {
      size: 21,
      weight: 700,
      anchor: "end",
    }) +
    text(x + 20, y + 63, "HP", { size: 16, weight: 700, fill: "#fbbf24" }) +
    meter(
      x + 52,
      y + 51,
      width - 72,
      13,
      ratio,
      ratio > 0.5 ? "#22c55e" : ratio > 0.2 ? "#eab308" : "#ef4444",
    ) +
    text(x + width - 20, y + 84, numbers, {
      size: 17,
      weight: 700,
      anchor: "end",
    }) +
    (label
      ? rect(x + 52, y + 70, label.length * 11 + 14, 19, 5, tint) +
        text(x + 59 + label.length * 5.5, y + 85, label, {
          size: 14,
          weight: 700,
          fill: "#0b1224",
          anchor: "middle",
        })
      : "") +
    (states.length > 1
      ? team(states, x + (label ? 62 + label.length * 11 + 20 : 60), y + 80)
      : "") +
    // Experience toward the next level, under your own Pokémon only.
    (index
      ? ""
      : text(x + 20, y + 107, "EXP", {
          size: 12,
          weight: 700,
          fill: "#7dd3fc",
        }) +
        meter(
          x + 52,
          y + 99,
          width - 72,
          6,
          mon.xp ? mon.xp[0] / mon.xp[1] : 1,
          "#38bdf8",
        ))
  );
}

// Splits a message into two lines that fit the text box.
export function lines(message, room = 58) {
  const words = String(message ?? "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]+\s*/gu, "")
    .split(/\s+/)
    .filter(Boolean);
  const rows = [""];
  for (const word of words) {
    if (rows.at(-1) && `${rows.at(-1)} ${word}`.length > room) rows.push("");
    rows.push(`${rows.pop()} ${word}`.trim());
  }
  return rows.length > 2
    ? [rows[0], clip(rows.slice(1).join(" "), room)]
    : rows;
}
const frame =
  rect(0, GROUND, WIDTH, HEIGHT - GROUND, 0, "#0b1224") +
  rect(
    12,
    GROUND + 10,
    WIDTH - 24,
    HEIGHT - GROUND - 20,
    14,
    "#16203a",
    'stroke="#e2e8f0" stroke-opacity="0.75" stroke-width="3"',
  );
function message(value) {
  const rows = lines(value);
  return (
    frame +
    rows
      .map((row, i) =>
        text(38, GROUND + (rows.length > 1 ? 50 : 65) + i * 34, row, {
          size: 26,
          weight: 600,
        }),
      )
      .join("")
  );
}
// Up to four moves in place of the message, two on a line. Each has its type's
// colour, and one without PP is faded.
function choices(moves) {
  const top = GROUND + (moves.length > 2 ? 17 : 37);
  return (
    frame +
    moves
      .slice(0, 4)
      .map(({ name, type, pp, max }, i) => {
        const x = 22 + (i % 2) * 432,
          y = top + Math.floor(i / 2) * 41;
        const tint = TYPE_COLORS[type] ?? TYPE_COLORS.normal;
        return `<g opacity="${pp > 0 ? 1 : 0.4}">${
          rect(
            x,
            y,
            424,
            37,
            9,
            tint,
            `fill-opacity="0.3" stroke="${tint}" stroke-width="2"`,
          ) +
          text(x + 14, y + 26, `${i + 1}`, {
            size: 21,
            weight: 700,
            fill: tint,
          }) +
          text(x + 38, y + 26, clip(name, 22), { size: 21, weight: 700 }) +
          text(x + 412, y + 25, `PP ${pp}/${max}`, {
            size: 17,
            weight: 600,
            anchor: "end",
          })
        }</g>`;
      })
      .join("")
  );
}

// Fits a sprite on its spot. Pixels stay sharp: they are repeated, not blurred.
async function place(sharp, art, spot, faces) {
  if (!art) return null;
  try {
    const source = sharp(art.data, { limitInputPixels: 16_000_000 });
    const { width, height } = await source.metadata();
    const scale = Math.min(
      art.pixels ? spot.scale : Infinity,
      spot.width / width,
      spot.height / height,
    );
    let image = source.resize(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
      { fit: "fill", kernel: art.pixels ? "nearest" : "lanczos3" },
    );
    if (faces) image = image.flop();
    const { data, info } = await image
      .png()
      .toBuffer({ resolveWithObject: true });
    return {
      input: data,
      left: Math.round(spot.x - info.width / 2),
      top: Math.max(0, Math.round(spot.y - 12 - info.height)),
    };
  } catch {
    return null;
  }
}

// `arts` holds { data, pixels, front } for each side, or undefined.
export async function renderField(sharp, scene, arts) {
  const { mons, teams, moves, sides = [0, 1], text: line } = scene;
  const images = await Promise.all(
    mons.map((mon, i) =>
      // Someone who fainted has left the field.
      mon.hp > 0
        ? // Front pictures look left; yours has to look at the other side.
          place(sharp, arts[i], SPOTS[i], !i && arts[i]?.front)
        : null,
    ),
  );
  const under = background(PLACES[scene.place] ? scene.place : "grass");
  const over =
    mons
      .map((mon, i) =>
        images[i] || mon.hp <= 0
          ? ""
          : text(SPOTS[i].x, SPOTS[i].y - 60, `#${mon.id}`, {
              size: 54,
              weight: 700,
              fill: "#0b1224",
              anchor: "middle",
              opacity: 0.6,
            }),
      )
      .join("") +
    (moves?.length ? choices(moves) : message(line)) +
    mons.map((mon, i) => box(mon, i, teams[i], SIDES[sides[i]])).join("");
  return sharp(svg(under))
    .composite([
      ...images.filter(Boolean),
      { input: svg(over), left: 0, top: 0 },
    ])
    .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
    .toBuffer();
}
