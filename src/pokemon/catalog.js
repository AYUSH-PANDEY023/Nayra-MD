import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { randomInt, randomUUID } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { HELD, MACHINES } from "./world.js";

export const data = JSON.parse(
  gunzipSync(
    readFileSync(new URL("../../assets/pokemon-data.json.gz", import.meta.url)),
  ),
);
export const roll = () => randomInt(0x1000000) / 0x1000000;
export const integer = (max, rng = roll) => Math.floor(rng() * max);
export const species = Object.values(data.pokemon);
export const TYPES = [
  null,
  "normal",
  "fighting",
  "flying",
  "poison",
  "ground",
  "rock",
  "bug",
  "ghost",
  "steel",
  "fire",
  "water",
  "grass",
  "electric",
  "psychic",
  "ice",
  "dragon",
  "dark",
  "fairy",
];
const byName = new Map(species.map((p) => [p.name, p]));
export const keyOf = (text = "") =>
  text
    .toLowerCase()
    .replace(/^--/, "")
    .replace(/[ ._]+/g, "-");
export function lookup(text) {
  const p = Object.hasOwn(data.pokemon, text)
    ? data.pokemon[text]
    : byName.get(keyOf(text));
  if (!p)
    throw new CommandError(
      "Unknown Pokémon. Use a species name or National Pokédex number.",
    );
  return p;
}
export function stats(p) {
  const base = data.pokemon[p.species].stats;
  const nature = data.natures[p.nature];
  return base.map((b, i) => {
    if (i === 0 && p.species === 292) return 1;
    const value = Math.floor(
      ((2 * b + p.ivs[i] + Math.floor(p.evs[i] / 4)) * p.level) / 100,
    );
    if (i === 0) return value + p.level + 10;
    const modifier =
      nature.up === nature.down
        ? 1
        : nature.up === i
          ? 1.1
          : nature.down === i
            ? 0.9
            : 1;
    return Math.floor((value + 5) * modifier);
  });
}
export function available(p) {
  return data.pokemon[p.species].learn.filter(([level]) => level <= p.level);
}
export function moveSlot(id) {
  return { id, pp: data.moves[id].pp };
}
export function createPokemon(id, level, rng = roll) {
  const s = lookup(id);
  const p = {
    id: randomUUID(),
    species: s.id,
    level,
    xp: data.experience[s.growth][level],
    ivs: Array.from({ length: 6 }, () => integer(32, rng)),
    evs: [0, 0, 0, 0, 0, 0],
    nature: integer(data.natures.length, rng),
    shiny: integer(4096, rng) === 0,
    gender:
      s.genderRate < 0
        ? "genderless"
        : rng() < s.genderRate / 8
          ? "female"
          : "male",
    friendship: s.friendship,
    status: null,
    moves: [],
    hp: 0,
    ability: s.abilities?.[integer(s.abilities.length, rng)] ?? null,
  };
  p.moves = available(p)
    .slice(-4)
    .map(([, mid]) => moveSlot(mid));
  if (!p.moves.some((m) => data.moves[m.id].power)) {
    if (p.moves.length === 4) p.moves.pop();
    p.moves.push(moveSlot(33));
  }
  p.hp = stats(p)[0];
  return p;
}
// Names are stored in lower case. Shown with capitals ("Mr-Mime"), they still
// work when copied into a command.
export const title = (name) =>
  name.replace(/(^|-)[a-z]/g, (letters) => letters.toUpperCase());
export const speciesName = (id) => title(data.pokemon[id].name);
// "water-gun" is shown as "Water Gun". These really have a hyphen.
const HYPHENATED = new Set(["soft-boiled", "mud-slap", "x-scissor"]);
export const moveTitle = (name) =>
  HYPHENATED.has(name) ? title(name) : title(name).replaceAll("-", " ");
export const moveName = (id) => moveTitle(data.moves[id].name);
export const label = (p) => p.nickname || speciesName(p.species);
// The name in battle messages: "Wild Skrelp" and "Foe Onix" can't be mistaken
// for your own. round() in battle.js sets `side` while a turn is played.
export const called = (p) => `${p.side ? `${p.side} ` : ""}${label(p)}`;
export const night = (now) => {
  const h = new Date(now).getUTCHours();
  return h < 6 || h >= 18;
};
export function restore(p) {
  p.hp = stats(p)[0];
  p.status = null;
  delete p.toxic;
  delete p.sleepTurns;
  for (const m of p.moves) m.pp = data.moves[m.id].pp;
}
export function gain(p, defeated) {
  const old = stats(p)[0];
  const s = data.pokemon[p.species];
  p.xp = Math.min(
    data.experience[s.growth][100],
    p.xp +
      Math.max(
        1,
        Math.floor((data.pokemon[defeated.species].exp * defeated.level) / 7),
      ),
  );
  while (p.level < 100 && p.xp >= data.experience[s.growth][p.level + 1])
    p.level++;
  for (let i = 0; i < 6; i++)
    p.evs[i] += Math.max(
      0,
      Math.min(
        data.pokemon[defeated.species].effort[i],
        252 - p.evs[i],
        510 - p.evs.reduce((a, b) => a + b, 0),
      ),
    );
  p.friendship = Math.min(255, p.friendship + 3);
  if (p.hp > 0) p.hp += stats(p)[0] - old;
}
export function gainExperience(p, amount) {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new Error("Invalid earned experience");
  const old = stats(p)[0],
    s = data.pokemon[p.species];
  p.xp = Math.min(data.experience[s.growth][100], p.xp + amount);
  while (p.level < 100 && p.xp >= data.experience[s.growth][p.level + 1])
    p.level++;
  if (p.hp > 0) p.hp += stats(p)[0] - old;
}
export const SHOP = {
  pokeball: { price: 500, gives: 5, ball: 1 },
  greatball: { price: 1000, gives: 3, ball: 1.5 },
  ultraball: { price: 2000, gives: 1, ball: 2 },
  masterball: { price: 20000, gives: 1, ball: 255 },
  duskball: { price: 1500, gives: 2, ball: 1, ability: "3× at night (UTC)" },
  rageball: {
    price: 1500,
    gives: 2,
    ball: 1,
    ability: "Stronger at low wild HP",
  },
  titanball: {
    price: 10000,
    gives: 1,
    ball: 1,
    ability: "3× on legendary species",
  },
  chaosball: { price: 800, gives: 3, ball: 1, ability: "Random 0.5–3× bonus" },
  healball: {
    price: 1200,
    gives: 2,
    ball: 1,
    ability: "Restores caught Pokémon",
  },
  kingball: { price: 15000, gives: 1, ball: 3 },
  curseball: {
    price: 3000,
    gives: 1,
    ball: 3,
    ability: "Costs half your lead's HP",
  },
  dreamball: {
    price: 5000,
    gives: 1,
    ball: 1,
    ability: "3× on sleeping targets",
  },
  stealthball: { price: 2500, gives: 2, ball: 2 },
  beastball: {
    price: 4000,
    gives: 1,
    ball: 1,
    ability: "50% chance of 5×, otherwise 0.1×",
  },
  potion: { price: 100, gives: 1, heal: 20 },
  superpotion: { price: 300, gives: 1, heal: 60 },
  fullrestore: { price: 600, gives: 1, heal: 9999, cure: true },
  revive: { price: 500, gives: 1, revive: 0.5 },
  maxrevive: { price: 1200, gives: 1, revive: 1 },
  antidote: { price: 150, gives: 1, cures: "poison" },
  burnheal: { price: 150, gives: 1, cures: "burn" },
  iceheal: { price: 150, gives: 1, cures: "freeze" },
  awakening: { price: 150, gives: 1, cures: "sleep" },
  paralyzeheal: { price: 150, gives: 1, cures: "paralysis" },
  rarecandy: { price: 1200, gives: 1 },
  moonstone: { price: 2500, gives: 1, stone: "moon-stone" },
  thunderstone: { price: 2500, gives: 1, stone: "thunder-stone" },
  firestone: { price: 2500, gives: 1, stone: "fire-stone" },
  waterstone: { price: 2500, gives: 1, stone: "water-stone" },
  leafstone: { price: 2500, gives: 1, stone: "leaf-stone" },
  sunstone: { price: 2500, gives: 1, stone: "sun-stone" },
  icestone: { price: 2500, gives: 1, stone: "ice-stone" },
  dawnstone: { price: 2500, gives: 1, stone: "dawn-stone" },
  duskstone: { price: 2500, gives: 1, stone: "dusk-stone" },
  shinystone: { price: 2500, gives: 1, stone: "shiny-stone" },
  ...HELD,
  ...MACHINES,
};
export const EGGS = {
  normal: { price: 1500, steps: 5000, shiny: 512 },
  great: { price: 3500, steps: 3000, shiny: 256 },
  ultra: { price: 8000, steps: 2000, shiny: 128 },
  master: { price: 14000, steps: 1000, shiny: 64 },
  mystery: { price: 2000, steps: 6000, shiny: 400 },
};
export const GYMS = {
  fire: 6,
  water: 9,
  electric: 26,
  grass: 3,
  psychic: 65,
  dark: 197,
  dragon: 149,
  fighting: 68,
};
export const STARTERS = [
  1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501, 650, 653,
  656, 722, 725, 728, 810, 813, 816, 906, 909, 912,
];
