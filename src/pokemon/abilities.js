import { data, stats, called, title } from "./catalog.js";
export const ability = (p) => p.copiedAbility ?? p.ability;
const hurt = (p, amount) => {
  const lost = Math.min(p.hp, Math.max(1, Math.floor(amount)));
  p.hp -= lost;
  return lost;
};
const AFFLICTED = {
  poison: "was poisoned",
  burn: "was burned",
  paralysis: "was paralyzed and may be unable to move",
  sleep: "fell asleep",
  freeze: "was frozen solid",
};
const WEATHER = {
  rain: "It started to rain!",
  sun: "The sunlight turned harsh!",
  sand: "A sandstorm kicked up!",
};
export const SUPPORTED_ABILITIES = new Set([
  "air-lock",
  "cloud-nine",
  "overgrow",
  "blaze",
  "torrent",
  "swarm",
  "huge-power",
  "pure-power",
  "guts",
  "marvel-scale",
  "thick-fat",
  "levitate",
  "flash-fire",
  "water-absorb",
  "volt-absorb",
  "wonder-guard",
  "sturdy",
  "battle-armor",
  "shell-armor",
  "compound-eyes",
  "hustle",
  "keen-eye",
  "clear-body",
  "white-smoke",
  "hyper-cutter",
  "limber",
  "insomnia",
  "vital-spirit",
  "immunity",
  "water-veil",
  "magma-armor",
  "own-tempo",
  "soundproof",
  "inner-focus",
  "rock-head",
  "serene-grace",
  "shield-dust",
  "static",
  "flame-body",
  "poison-point",
  "effect-spore",
  "cute-charm",
  "rough-skin",
  "truant",
  "early-bird",
  "natural-cure",
  "intimidate",
  "trace",
  "pressure",
  "speed-boost",
  "shed-skin",
  "synchronize",
  "drizzle",
  "drought",
  "sand-stream",
  "chlorophyll",
  "swift-swim",
  "sand-veil",
  "rain-dish",
  "arena-trap",
  "shadow-tag",
  "magnet-pull",
]);
export function statusImmune(p, status) {
  const a = ability(p),
    types = data.pokemon[p.species].types;
  return (
    (status === "poison" &&
      (types.includes("poison") ||
        types.includes("steel") ||
        a === "immunity")) ||
    (status === "burn" && (types.includes("fire") || a === "water-veil")) ||
    (status === "freeze" && (types.includes("ice") || a === "magma-armor")) ||
    (status === "paralysis" && a === "limber") ||
    (status === "sleep" && ["insomnia", "vital-spirit"].includes(a))
  );
}
export function applyStatus(p, status, rng, logs) {
  if (p.status || !status || statusImmune(p, status)) return false;
  p.status = status;
  if (status === "sleep") p.sleepTurns = 2 + Math.floor(rng() * 4);
  logs.push(`${called(p)} ${AFFLICTED[status]}!`);
  return true;
}
export function entered(b, i, logs) {
  b.entered ??= [null, null];
  const p = b.teams[i][b.active[i]],
    target = b.teams[1 - i][b.active[1 - i]];
  if (b.entered[i] === p.id || p.hp <= 0) return;
  b.entered[i] = p.id;
  if (ability(p) === "trace" && ability(target) !== "trace")
    p.copiedAbility = ability(target);
  const a = ability(p),
    weather = { drizzle: "rain", drought: "sun", "sand-stream": "sand" }[a];
  if (weather) {
    b.weather = weather;
    logs.push(`${called(p)}'s ${title(a)}! ${WEATHER[weather]}`);
  }
  if (
    a === "intimidate" &&
    !["clear-body", "white-smoke", "hyper-cutter"].includes(ability(target))
  ) {
    target.stages ??= [0, 0, 0, 0, 0, 0, 0, 0];
    target.stages[1] = Math.max(-6, target.stages[1] - 1);
    logs.push(`${called(p)}'s Intimidate lowered ${called(target)}'s Attack!`);
  }
}
export function attackModifier(p, move) {
  const a = ability(p);
  if (!move.special && ["huge-power", "pure-power"].includes(a)) return 2;
  if (!move.special && (a === "hustle" || (a === "guts" && p.status)))
    return 1.5;
  return 1;
}
export function powerModifier(p, target, move, weather) {
  const a = ability(p),
    def = ability(target);
  let n = 1;
  if (
    p.hp <= Math.floor(stats(p)[0] / 3) &&
    { overgrow: "grass", blaze: "fire", torrent: "water", swarm: "bug" }[a] ===
      move.type
  )
    n *= 1.5;
  if (def === "thick-fat" && ["fire", "ice"].includes(move.type)) n *= 0.5;
  if (a === "flash-fire" && p.flashFire && move.type === "fire") n *= 1.5;
  if (
    ["fire", "water"].includes(move.type) &&
    ["sun", "rain"].includes(weather)
  )
    n *= (weather === "sun") === (move.type === "fire") ? 1.5 : 0.5;
  if (
    {
      charcoal: "fire",
      mysticwater: "water",
      miracleseed: "grass",
      metalcoat: "steel",
    }[p.held] === move.type
  )
    n *= 1.1;
  return n;
}
export function immune(p, move, effectiveness, logs) {
  const a = ability(p);
  if (
    (a === "levitate" && move.type === "ground") ||
    (a === "wonder-guard" && move.power && effectiveness <= 1)
  ) {
    logs?.push(`${called(p)}'s ${title(a)} makes it immune!`);
    return true;
  }
  if (
    (a === "flash-fire" && move.type === "fire") ||
    (a === "water-absorb" && move.type === "water") ||
    (a === "volt-absorb" && move.type === "electric")
  ) {
    if (a === "flash-fire") p.flashFire = true;
    else
      p.hp = Math.min(
        stats(p)[0],
        p.hp + Math.max(1, Math.floor(stats(p)[0] / 4)),
      );
    logs?.push(
      a === "flash-fire"
        ? `${called(p)}'s Flash-Fire powered up its Fire moves!`
        : `${called(p)}'s ${title(a)} turned the attack into HP!`,
    );
    return true;
  }
  return false;
}
export function effectiveSpeed(p, weather) {
  const boosted =
    (weather === "sun" && ability(p) === "chlorophyll") ||
    (weather === "rain" && ability(p) === "swift-swim");
  return (
    stats(p)[5] * (p.status === "paralysis" ? 0.25 : 1) * (boosted ? 2 : 1)
  );
}
export function trapped(p, target) {
  const a = ability(target),
    types = data.pokemon[p.species].types;
  return (
    a === "shadow-tag" ||
    (a === "magnet-pull" && types.includes("steel")) ||
    (a === "arena-trap" &&
      !types.includes("flying") &&
      ability(p) !== "levitate")
  );
}
export function contact(attacker, defender, move, rng, logs) {
  if (!move.contact || attacker.hp <= 0) return;
  const a = ability(defender);
  if (a === "rough-skin") {
    const lost = hurt(attacker, stats(attacker)[0] / 16);
    logs.push(`${called(attacker)} lost ${lost} HP to Rough-Skin!`);
  }
  const status = {
    static: "paralysis",
    "flame-body": "burn",
    "poison-point": "poison",
  }[a];
  if (status && rng() < 0.3) applyStatus(attacker, status, rng, logs);
  if (a === "effect-spore" && rng() < 0.1)
    applyStatus(
      attacker,
      ["poison", "paralysis", "sleep"][Math.floor(rng() * 3)],
      rng,
      logs,
    );
  if (
    a === "cute-charm" &&
    rng() < 0.3 &&
    attacker.gender !== defender.gender &&
    ![attacker.gender, defender.gender].includes("genderless")
  ) {
    attacker.attractedTo = defender.id;
    logs.push(`${called(attacker)} fell in love!`);
  }
}
export function endAbility(p, weather, rng, logs) {
  if (p.hp <= 0) return;
  const a = ability(p),
    max = stats(p)[0];
  if (a === "speed-boost") {
    p.stages ??= [0, 0, 0, 0, 0, 0, 0, 0];
    if (p.stages[5] < 6) {
      p.stages[5]++;
      logs.push(`${called(p)}'s Speed-Boost raised its Speed!`);
    }
  }
  if (a === "shed-skin" && p.status && rng() < 1 / 3) {
    p.status = null;
    delete p.toxic;
    delete p.sleepTurns;
    logs.push(`${called(p)}'s Shed-Skin cured it!`);
  }
  const recover = (source) => {
    if (p.hp >= max) return;
    p.hp = Math.min(max, p.hp + Math.max(1, Math.floor(max / 16)));
    logs.push(`${called(p)} got some HP back from ${source}.`);
  };
  if (a === "rain-dish" && weather === "rain") recover("Rain-Dish");
  if (p.held === "leftovers") recover("its Leftovers");
  if (p.held === "oranberry" && p.hp <= max / 2) {
    p.hp = Math.min(max, p.hp + 10);
    p.held = null;
    logs.push(`${called(p)} ate its Oran Berry and got 10 HP back!`);
  }
  if (p.held === "lumberry" && (p.status || p.confusion)) {
    p.status = null;
    delete p.confusion;
    delete p.toxic;
    delete p.sleepTurns;
    p.held = null;
    logs.push(`${called(p)} ate its Lum Berry and feels fine again!`);
  }
}
