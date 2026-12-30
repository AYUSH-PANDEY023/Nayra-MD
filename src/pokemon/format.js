// Shared look for Pokémon screens: type icons, coloured HP bars and item
// groups, built on the same panel style as the economy screens.
import { data, label, moveName, stats, title } from "./catalog.js";

export const TYPE_ICONS = {
  normal: "⚪",
  fire: "🔥",
  water: "💧",
  grass: "🌿",
  electric: "⚡",
  ice: "❄️",
  fighting: "🥊",
  poison: "☠️",
  ground: "⛰️",
  flying: "🪽",
  psychic: "🔮",
  bug: "🐛",
  rock: "🪨",
  ghost: "👻",
  dragon: "🐉",
  dark: "🌑",
  steel: "⚙️",
  fairy: "🧚",
};

export const TYPE_COLORS = {
  normal: "#a3a38a",
  fire: "#f5803e",
  water: "#5b8ff5",
  grass: "#5fbf57",
  electric: "#f2c52e",
  ice: "#7fd4d6",
  fighting: "#d5433b",
  poison: "#b05cc4",
  ground: "#d9b45a",
  flying: "#9d8df0",
  psychic: "#f7598b",
  bug: "#a3b52a",
  rock: "#b9a13f",
  ghost: "#7d63ad",
  dragon: "#7547f5",
  dark: "#8a6f5e",
  steel: "#a5a8c4",
  fairy: "#ee94b8",
};

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// "Timid (+Spe −Atk)", or just the name when it changes nothing.
const SHORT = ["HP", "Atk", "Def", "SpA", "SpD", "Spe"];
export function natureText(index) {
  const { name, up, down } = data.natures[index];
  return up === down
    ? title(name)
    : `${title(name)} (+${SHORT[up]} −${SHORT[down]})`;
}

export const typeLine = (types) =>
  types
    .map((type) => `${TYPE_ICONS[type] ?? "❔"} ${capital(type)}`)
    .join(" · ");

// 🟩🟩🟩🟩⬜⬜ 14/20, green above half, yellow above a fifth, then red.
export function hpBar(hp, max, size = 6) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
  const filled = hp > 0 ? Math.max(1, Math.round(ratio * size)) : 0;
  const block = ratio > 0.5 ? "🟩" : ratio > 0.2 ? "🟨" : "🟥";
  return `${block.repeat(filled)}${"⬜".repeat(size - filled)} ${hp}/${max}`;
}

const STATUS_ICONS = {
  burn: "🔥",
  poison: "☠️",
  toxic: "☠️",
  paralysis: "⚡",
  sleep: "💤",
  freeze: "🧊",
};
export const statusText = (status) =>
  status ? ` · ${STATUS_ICONS[status] ?? "⚠️"} ${status}` : "";

// Two lines per Pokémon: name and level, then its HP bar.
export const monLine = (p, i) =>
  `${i + 1}. ${p.shiny ? "✨ " : ""}*${label(p)}* · Lv.${p.level}\n      ❤️ ${hpBar(p.hp, stats(p)[0])}${p.hp > 0 ? statusText(p.status) : " · 💀 fainted"}`;

export const moveLine = (m, i) => {
  const move = data.moves[m.id];
  return `${["1️⃣", "2️⃣", "3️⃣", "4️⃣"][i] ?? `${i + 1}.`} *${moveName(m.id)}* · ${TYPE_ICONS[move.type] ?? "❔"} ${move.type}${move.power ? ` · power ${move.power}` : ""} · ${m.pp}/${move.pp} PP`;
};

// "Poké Ball" and "Full Restore" for messages; commands keep the plain ID.
const ITEM_NAMES = {
  pokeball: "Poké Ball",
  superpotion: "Super Potion",
  fullrestore: "Full Restore",
  maxrevive: "Max Revive",
  burnheal: "Burn Heal",
  iceheal: "Ice Heal",
  paralyzeheal: "Paralyze Heal",
};
export const itemName = (id) =>
  ITEM_NAMES[id] ??
  capital(
    id.length > 4 && id.endsWith("ball") ? `${id.slice(0, -4)} Ball` : id,
  );

// A move on a button: "🔥 Ember · 25 PP".
export const moveButton = ({ id, pp }) =>
  `${TYPE_ICONS[data.moves[id].type] ?? "❔"} ${moveName(id)} · ${pp} PP`;

// The same with its article, bold if asked: "a Potion", "an *Ultra Ball*".
export function anItem(id, bold = false) {
  const name = itemName(id);
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${bold ? `*${name}*` : name}`;
}

// Groups for the bag and PokéMart.
export function itemGroup(id) {
  if (id.endsWith("ball")) return "balls";
  if (/^(tm|hm)/.test(id)) return "machines";
  if (/stone$|^rarecandy$/.test(id)) return "evolution";
  if (/potion|revive|restore|heal$|antidote|awakening/.test(id))
    return "medicine";
  return "held";
}
export const ITEM_GROUPS = [
  ["balls", "🔴 *Poké Balls*"],
  ["medicine", "💊 *Medicine*"],
  ["evolution", "💎 *Evolution*"],
  ["held", "🎒 *Held items*"],
  ["machines", "💿 *TMs & HMs*"],
];
