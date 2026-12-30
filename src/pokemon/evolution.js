import {
  data,
  label,
  stats,
  moveName,
  speciesName,
  SHOP,
  TYPES,
  keyOf,
  night,
} from "./catalog.js";
import { HELD } from "./world.js";

// What this Pokémon still needs before it can evolve, in words.
export function evolutionNeeds(mon) {
  if (mon.held === "everstone")
    return `*${label(mon)}* holds an Everstone, which blocks evolution. Take it off first.`;
  const ways = (data.evolutions[mon.species] ?? []).flatMap((rule) => {
    if (!data.pokemon[rule.to] || !possible(rule, mon.species)) return [];
    const stone = stoneFor(rule);
    const needs = [
      rule.minimum_level && `Lv.${rule.minimum_level}`,
      rule.minimum_happiness && `friendship ${rule.minimum_happiness}`,
      rule.evolution_trigger_id === "3" &&
        stone &&
        `${/^i/.test(stone) ? "an" : "a"} ${stone}`,
      rule.evolution_trigger_id === "2" && "a trade",
      rule.held_item_id && `holding ${itemKey(rule.held_item_id)}`,
      rule.time_of_day && `${rule.time_of_day}time (UTC)`,
      rule.gender_id && `to be ${rule.gender_id === "1" ? "female" : "male"}`,
      rule.known_move_id && `the move ${moveName(rule.known_move_id)}`,
      rule.known_move_type_id &&
        `a ${TYPES[Number(rule.known_move_type_id)]} move`,
      rule.party_species_id &&
        `*${speciesName(rule.party_species_id)}* in your party`,
      rule.party_type_id &&
        `a ${TYPES[Number(rule.party_type_id)]} type in your party`,
      rule.relative_physical_stats &&
        `Attack ${{ 1: "above", 0: "equal to", "-1": "below" }[rule.relative_physical_stats]} Defense`,
    ].filter(Boolean);
    return needs.length
      ? [`*${speciesName(rule.to)}* needs ${needs.join(" + ")}`]
      : [];
  });
  return ways.length
    ? `*${label(mon)}* can't evolve yet. ${[...new Set(ways)].join("; ")}.`
    : `*${label(mon)}* doesn't evolve any further here.`;
}

// Conditions the game can check. A rule with any other condition never applies.
const known = new Set([
  "to",
  "evolution_trigger_id",
  "trigger_item_id",
  "minimum_level",
  "held_item_id",
  "gender_id",
  "time_of_day",
  "minimum_happiness",
  "known_move_id",
  "known_move_type_id",
  "relative_physical_stats",
  "party_species_id",
  "party_type_id",
  "required_pokemon_form_id",
  "evolved_pokemon_form_id",
]);
const itemKey = (id) => id.replace(/-/g, "");
const stoneFor = (rule) =>
  Object.keys(SHOP).find(
    (id) => SHOP[id].stone && SHOP[id].stone === rule.trigger_item_id,
  );
// Whether this species could ever meet the rule: right form, by level, trade or
// stone, and only with moves and items that exist in this game.
const possible = (rule, species) =>
  Object.keys(rule).every((key) => known.has(key)) &&
  (!rule.required_pokemon_form_id ||
    Number(rule.required_pokemon_form_id) === data.forms[species]) &&
  (!rule.evolved_pokemon_form_id ||
    Number(rule.evolved_pokemon_form_id) === data.forms[rule.to]) &&
  (["1", "2"].includes(rule.evolution_trigger_id) ||
    (rule.evolution_trigger_id === "3" && Boolean(stoneFor(rule)))) &&
  (!rule.held_item_id || Boolean(HELD[itemKey(rule.held_item_id)])) &&
  (!rule.known_move_id || Boolean(data.moves[rule.known_move_id]));

// The evolution rules this Pokémon meets right now: by level or friendship, or
// with a stone (`item`), or after a trade.
export function evolutionsFor(mon, p, { item, target, now, traded = false }) {
  if (mon.held === "everstone") return [];
  const rules = (data.evolutions[mon.species] ?? []).filter(
    (r) => !target || data.pokemon[r.to]?.name === keyOf(target),
  );
  return rules.filter((r) => {
    if (!possible(r, mon.species)) return false;
    if (
      item
        ? r.evolution_trigger_id !== "3" || r.trigger_item_id !== item
        : r.evolution_trigger_id !== (traded ? "2" : "1")
    )
      return false;
    if (r.minimum_level && mon.level < Number(r.minimum_level)) return false;
    if (r.held_item_id && itemKey(r.held_item_id) !== mon.held) return false;
    if (r.minimum_happiness && mon.friendship < Number(r.minimum_happiness))
      return false;
    if (r.gender_id && mon.gender !== (r.gender_id === "1" ? "female" : "male"))
      return false;
    if (r.time_of_day && r.time_of_day !== (night(now) ? "night" : "day"))
      return false;
    if (
      r.known_move_id &&
      !mon.moves.some((m) => m.id === Number(r.known_move_id))
    )
      return false;
    if (
      r.known_move_type_id &&
      !mon.moves.some(
        (m) => data.moves[m.id].type === TYPES[Number(r.known_move_type_id)],
      )
    )
      return false;
    if (
      r.relative_physical_stats &&
      Math.sign(stats(mon)[1] - stats(mon)[2]) !==
        Number(r.relative_physical_stats)
    )
      return false;
    if (
      r.party_species_id &&
      !p.party.some((m) => m.species === Number(r.party_species_id))
    )
      return false;
    if (
      r.party_type_id &&
      !p.party.some((m) =>
        data.pokemon[m.species].types.includes(TYPES[Number(r.party_type_id)]),
      )
    )
      return false;
    return true;
  });
}
