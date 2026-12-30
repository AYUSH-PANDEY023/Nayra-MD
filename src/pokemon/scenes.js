// What the picture on a Pokémon reply shows. A command describes it here and
// showcase.js draws it, outside the game's database transaction.
import { cleanName } from "../economy/format.js";
import { data, label, moveName, stats, title } from "./catalog.js";

// A trainer's own Pokémon, or a species on its own when it has no level.
export function portrait(mon, slot) {
  if (!mon.species)
    return {
      id: mon.id,
      slot,
      name: title(mon.name),
      types: mon.types,
      stats: mon.stats,
    };
  const species = data.pokemon[mon.species];
  const levels = data.experience[species.growth];
  const values = stats(mon);
  return {
    id: species.id,
    slot,
    name: label(mon),
    types: species.types,
    shiny: mon.shiny,
    level: mon.level,
    hp: mon.hp,
    max: values[0],
    status: mon.status,
    stats: values,
    // Earned and needed on the way to the next level.
    xp:
      mon.level < 100
        ? [
            Math.max(0, mon.xp - levels[mon.level]),
            levels[mon.level + 1] - levels[mon.level],
          ]
        : null,
  };
}
const set = (c, scene) => {
  if (c?.notes) c.notes.scene = scene;
};
export const showOne = (c, heading, mon) =>
  set(c, { kind: "one", title: heading, mons: [portrait(mon)] });
export const showPair = (c, heading, middle, one, two) =>
  set(c, {
    kind: "pair",
    title: heading,
    middle,
    mons: [portrait(one), portrait(two)],
  });
export const showParty = (c, p) => {
  const owner = cleanName(c.senderName) || p.name;
  set(c, {
    kind: "grid",
    title: "POKÉMON PARTY",
    owner: owner ? `Trainer: ${owner}` : "",
    note: `${p.party.length}/6 Pokémon`,
    footer: `${c.prefix ?? "-"}party ${p.party.length > 1 ? `<1-${p.party.length}>` : 1} for full stats`,
    slots: 6,
    mons: p.party.map((mon, i) => portrait(mon, i + 1)),
  });
};
export const showBox = (c, p, page, pages) => {
  const start = (page - 1) * 10;
  const mons = p.pc
    .slice(start, start + 10)
    .map((mon, i) => portrait(mon, start + i + 1));
  if (!mons.length) return;
  const owner = cleanName(c.senderName) || p.name;
  set(c, {
    kind: "grid",
    title: "PC STORAGE",
    owner: owner ? `Trainer: ${owner}` : "",
    note: `${p.pc.length}/200 · page ${page}/${pages}`,
    footer: `${c.prefix ?? "-"}t2party <slot> to take one along`,
    mons,
  });
};
export const showStarters = (c, ids, page, pages) =>
  set(c, {
    kind: "grid",
    title: "CHOOSE YOUR STARTER",
    owner: "",
    note: `Page ${page}/${pages}`,
    footer: `${c.prefix ?? "-"}startjourney <name>`,
    columns: 3,
    mons: ids.map((id) => portrait(data.pokemon[id])),
  });

// The kind of place a location is, for the battle background. Others are grass.
const PLACES = {
  forest: ["viridian-forest", "petalburg-woods", "safari-zone"],
  cave: [
    "mt-moon",
    "rock-tunnel",
    "victory-road",
    "granite-cave",
    "meteor-falls",
  ],
  water: ["seafoam", "ss-anne", "slateport", "cinnabar"],
  indoor: ["pokemon-tower", "silph-co", "pokemon-mansion", "indigo"],
  sky: ["sky-pillar"],
};
export const placeFor = (location, mode) =>
  mode === "gym" || mode === "tournament"
    ? "indoor"
    : (Object.keys(PLACES).find((kind) => PLACES[kind].includes(location)) ??
      "grass");

// The battle screen with a line of text. A challenge nobody has accepted yet
// shows who would face whom instead. `side` is the trainer looking at it.
export const showBattle = (c, b, line, side = 0) => {
  const sides = [side, 1 - side];
  const [one, two] = sides.map((i) => b.teams[i][b.active[i]]);
  if (!one || !two) return;
  if (b.pending)
    return showPair(c, `${b.mode.toUpperCase()} CHALLENGE`, "VS", one, two);
  set(c, {
    kind: "field",
    place: b.place,
    text: line,
    // Blue started the battle and red answered, whoever is looking.
    sides,
    mons: [portrait(one), portrait(two)],
    teams: sides.map((i) =>
      b.mode === "wild" && i ? [] : b.teams[i].map((mon) => mon.hp > 0),
    ),
  });
};
// The same screen with this trainer's moves to choose from.
export const showMoves = (c, b, side) => {
  showBattle(c, b, "", side);
  if (c?.notes?.scene?.kind === "field")
    c.notes.scene.moves = b.teams[side][b.active[side]].moves.map(
      ({ id, pp }) => {
        const { type, pp: max } = data.moves[id];
        return { name: moveName(id), type, pp, max };
      },
    );
};
// The team in a battle, numbered with the slots "battle switch" takes.
export const showTeam = (c, b, side) =>
  set(c, {
    kind: "grid",
    title: "WHO GOES IN?",
    owner: "",
    note: `${b.teams[side].filter((mon) => mon.hp > 0).length}/${b.teams[side].length} can battle`,
    footer: `${c.prefix ?? "-"}battle switch <slot>`,
    mons: b.teams[side].map((mon, i) => portrait(mon, i + 1)),
  });
