import {
  data,
  stats,
  called,
  night,
  roll,
  integer,
  moveTitle,
  SHOP,
} from "./catalog.js";
import { CommandError } from "../core/moderation.js";
import {
  ability,
  applyStatus,
  entered,
  attackModifier,
  powerModifier,
  immune,
  effectiveSpeed,
  trapped,
  contact,
  endAbility,
} from "./abilities.js";

export const effectiveness = (type, target) =>
  data.pokemon[target.species].types.reduce(
    (n, t) => n * (data.efficacy[`${type}:${t}`] ?? 1),
    1,
  );
const stages = (p) => (p.stages ??= [0, 0, 0, 0, 0, 0, 0, 0]);
const stage = (n) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));
const accuracyStage = (n) => {
  n = Math.max(-6, Math.min(6, n));
  return n >= 0 ? (3 + n) / 3 : 3 / (3 - n);
};

export function damage(attacker, defender, move, rng = roll, weather = null) {
  const a = stats(attacker),
    d = stats(defender),
    atk = move.special ? 3 : 1,
    def = move.special ? 4 : 2;
  const critical =
    !["battle-armor", "shell-armor"].includes(ability(defender)) &&
    rng() < (move.crit ? 1 / 8 : 1 / 16);
  const attack = Math.floor(
    a[atk] *
      attackModifier(attacker, move) *
      stage(Math.max(critical ? 0 : -6, stages(attacker)[atk])),
  );
  const defense = Math.max(
    1,
    Math.floor(
      d[def] *
        (def === 2 && ability(defender) === "marvel-scale" && defender.status
          ? 1.5
          : 1) *
        stage(Math.min(critical ? 0 : 6, stages(defender)[def])),
    ),
  );
  let power =
    Math.floor(
      Math.floor(
        ((Math.floor((2 * attacker.level) / 5) + 2) * move.power * attack) /
          defense,
      ) / 50,
    ) + 2;
  if (
    attacker.status === "burn" &&
    !move.special &&
    ability(attacker) !== "guts"
  )
    power = Math.floor(power / 2);
  if (critical) power *= 2;
  power = Math.floor(power * powerModifier(attacker, defender, move, weather));
  power = Math.floor((power * (217 + integer(39, rng))) / 255);
  if (data.pokemon[attacker.species].types.includes(move.type))
    power = Math.floor(power * 1.5);
  const type = effectiveness(move.type, defender);
  const blocked =
    (ability(defender) === "levitate" && move.type === "ground") ||
    (ability(defender) === "wonder-guard" && type <= 1);
  return {
    amount: type === 0 || blocked ? 0 : Math.max(1, Math.floor(power * type)),
    critical,
    type,
  };
}
// Chance (0–1) that this ball catches the wild Pokémon in its current state.
export function catchChance(ball, wild, { now, rng = roll }) {
  if (ball === "masterball") return 1;
  const s = data.pokemon[wild.species],
    max = stats(wild)[0];
  let bonus = SHOP[ball].ball;
  if (ball === "duskball" && night(now)) bonus = 3;
  if (ball === "rageball") bonus = 1 + 3 * (1 - wild.hp / max);
  if (ball === "titanball" && s.legendary) bonus = 3;
  if (ball === "chaosball") bonus = 0.5 + 2.5 * rng();
  if (ball === "dreamball" && wild.status === "sleep") bonus = 3;
  if (ball === "beastball") bonus = rng() < 0.5 ? 5 : 0.1;
  const status = ["sleep", "freeze"].includes(wild.status)
    ? 2
    : wild.status
      ? 1.5
      : 1;
  // The classic games' formula: the species' catch rate out of 255, the HP it
  // has lost, the ball and its status.
  return Math.min(
    1,
    Math.max(
      1 / 255,
      ((((3 * max - 2 * wild.hp) / (3 * max)) * s.catchRate) / 255) *
        bonus *
        status,
    ),
  );
}
// A ball has to hold through four checks. All four is a catch; fewer tells how
// close it was, and 0 means the ball missed. Together they equal `chance`.
export function shakes(chance, rng = roll) {
  const hold = chance ** 0.25;
  let held = 0;
  while (held < 4 && rng() < hold) held++;
  return held;
}
const STRUGGLE = {
  name: "struggle",
  type: null,
  power: 50,
  accuracy: 100,
  priority: 0,
  hits: [1, 1],
  drain: 0,
  effect: 1,
  changes: [],
  contact: true,
};
export function selected(p, choice) {
  if (!p.moves.some((m) => m.pp > 0)) return { move: STRUGGLE };
  const index = Number(choice) - 1,
    slot = Number.isInteger(index) ? p.moves[index] : null;
  if (!slot || slot.pp <= 0)
    throw new CommandError(
      "Choose a move with PP from the displayed slots (1–4).",
    );
  return { move: data.moves[slot.id], slot };
}
export function ai(p, opponent) {
  let best = 1,
    score = -1;
  p.moves.forEach((slot, i) => {
    const m = data.moves[slot.id],
      value =
        m.power *
        effectiveness(m.type, opponent) *
        (data.pokemon[p.species].types.includes(m.type) ? 1.5 : 1);
    if (slot.pp > 0 && value > score) {
      score = value;
      best = i + 1;
    }
  });
  return { kind: "move", slot: best };
}
const STAT_NAMES = [
  "HP",
  "Attack",
  "Defense",
  "Sp. Atk",
  "Sp. Def",
  "Speed",
  "accuracy",
  "evasiveness",
];
const effectText = (multiplier) =>
  multiplier > 1
    ? " It's super effective!"
    : multiplier < 1
      ? " It's not very effective..."
      : "";
function hit(p, target, { move, slot }, rng, logs, weather) {
  if (p.hp <= 0 || target.hp <= 0) return;
  if (ability(p) === "truant") {
    p.loafing = !p.loafing;
    if (!p.loafing) {
      logs.push(`${called(p)} is loafing around.`);
      return;
    }
  }
  if (p.flinch) {
    delete p.flinch;
    logs.push(`${called(p)} flinched and couldn't move!`);
    return;
  }
  if (p.attractedTo === target.id && rng() < 0.5) {
    logs.push(`${called(p)} is in love and couldn't attack!`);
    return;
  }
  if (p.status === "sleep") {
    p.sleepTurns = Math.max(
      0,
      (p.sleepTurns ?? 1) - (ability(p) === "early-bird" ? 2 : 1),
    );
    if (p.sleepTurns > 0) {
      logs.push(`${called(p)} is fast asleep.`);
      return;
    }
    p.status = null;
    logs.push(`${called(p)} woke up!`);
  }
  if (p.status === "freeze") {
    if (!["flame-wheel", "sacred-fire"].includes(move.name) && rng() >= 0.2) {
      logs.push(`${called(p)} is frozen solid!`);
      return;
    }
    p.status = null;
    logs.push(`${called(p)} thawed out!`);
  }
  if (p.status === "paralysis" && rng() < 0.25) {
    logs.push(`${called(p)} is paralyzed and can't move!`);
    return;
  }
  if (p.confusion > 0) {
    p.confusion--;
    if (!p.confusion) logs.push(`${called(p)} snapped out of its confusion!`);
    else if (rng() < 0.5) {
      const a = stats(p),
        lost = Math.max(
          1,
          Math.floor(
            Math.floor(
              ((Math.floor((2 * p.level) / 5) + 2) *
                40 *
                a[1] *
                stage(stages(p)[1])) /
                (a[2] * stage(stages(p)[2])),
            ) / 50,
          ) + 2,
        );
      p.hp = Math.max(0, p.hp - lost);
      logs.push(
        `${called(p)} is confused and hurt itself! It lost ${lost} HP.`,
      );
      return;
    }
  }
  if (slot)
    slot.pp = Math.max(0, slot.pp - (ability(target) === "pressure" ? 2 : 1));
  const accuracy =
    move.accuracy *
    (ability(p) === "compound-eyes"
      ? 1.3
      : ability(p) === "hustle" && !move.special && move.power
        ? 0.8
        : 1) *
    (weather === "sand" && ability(target) === "sand-veil" ? 0.8 : 1) *
    accuracyStage(stages(p)[6] - stages(target)[7]);
  if (![18, 79].includes(move.effect) && rng() * 100 >= accuracy) {
    logs.push(`${called(p)} used ${moveTitle(move.name)}, but it missed!`);
    return;
  }
  const multiplier = effectiveness(move.type, target);
  const used = `${called(p)} used ${moveTitle(move.name)}`;
  const blocked = [];
  if (!move.self && immune(target, move, multiplier, blocked)) {
    logs.push(`${used}! ${blocked.join(" ")}`);
    return;
  }
  if (
    !move.self &&
    ability(target) === "soundproof" &&
    [
      "growl",
      "sing",
      "supersonic",
      "screech",
      "snore",
      "uproar",
      "metal-sound",
      "hyper-voice",
      "grass-whistle",
      "bug-buzz",
      "boomburst",
      "sparkling-aria",
      "clanging-scales",
    ].includes(move.name)
  ) {
    logs.push(`${used}! ${called(target)}'s Soundproof blocked it!`);
    return;
  }
  if (!move.self && move.power && multiplier === 0) {
    logs.push(`${used}, but it doesn't affect ${called(target)}!`);
    return;
  }
  let inflicted = 0,
    critical = false,
    landed = 0;
  // What contact, recoil and healing add after the attack itself.
  const after = [];
  if (move.power) {
    let hits =
      (move.hits?.[0] ?? 1) +
      integer((move.hits?.[1] ?? 1) - (move.hits?.[0] ?? 1) + 1, rng);
    if (move.hits?.[0] === 2 && move.hits[1] === 5) {
      const r = rng();
      hits = r < 0.375 ? 2 : r < 0.75 ? 3 : r < 0.875 ? 4 : 5;
    }
    for (let i = 0; i < hits && target.hp > 0 && p.hp > 0; i++) {
      const result = damage(p, target, move, rng, weather);
      critical ||= result.critical;
      landed++;
      let actual = Math.min(
        result.amount,
        Math.max(0, target.hp - (move.effect === 102 ? 1 : 0)),
      );
      if (
        ability(target) === "sturdy" &&
        target.hp === stats(target)[0] &&
        actual >= target.hp
      )
        actual = target.hp - 1;
      target.hp -= actual;
      inflicted += actual;
      if (actual > 0 && move.type === "fire" && target.status === "freeze")
        target.status = null;
      if (move.drain && !(move.drain < 0 && ability(p) === "rock-head")) {
        const before = p.hp;
        p.hp = Math.max(
          0,
          Math.min(stats(p)[0], p.hp + Math.trunc((actual * move.drain) / 100)),
        );
        if (p.hp > before)
          after.push(`${called(p)} drained ${p.hp - before} HP back.`);
        if (p.hp < before)
          after.push(`${called(p)} lost ${before - p.hp} HP to the recoil!`);
      }
      if (actual > 0) contact(p, target, move, rng, after);
    }
    logs.push(
      `${used}!${critical ? " A critical hit!" : ""}${effectText(multiplier)}${landed > 1 ? ` It hit ${landed} times!` : ""} ${called(target)} lost ${inflicted} HP.`,
      ...after,
    );
    if (move === STRUGGLE) {
      const lost = Math.min(p.hp, Math.max(1, Math.floor(inflicted / 4)));
      p.hp -= lost;
      logs.push(`${called(p)} lost ${lost} HP to the recoil!`);
    }
  } else logs.push(`${used}!`);
  if (p.hp <= 0) return;
  const said = logs.length;
  if (move.healing) {
    const before = p.hp;
    p.hp = Math.min(
      stats(p)[0],
      p.hp + Math.floor((stats(p)[0] * move.healing) / 100),
    );
    if (p.hp > before) logs.push(`${called(p)} got ${p.hp - before} HP back.`);
  }
  const secondary = ability(p) === "serene-grace" ? 2 : 1,
    shield = ability(target) === "shield-dust" && move.power;
  if (
    move.changes?.length &&
    !shield &&
    (!move.power || rng() * 100 < move.statChance * secondary)
  ) {
    const subject = move.self ? p : target;
    if (subject.hp > 0)
      for (const [stat, change] of move.changes) {
        if (
          change < 0 &&
          subject === target &&
          (["clear-body", "white-smoke"].includes(ability(target)) ||
            (stat === 2 && ability(target) === "hyper-cutter") ||
            (stat === 7 && ability(target) === "keen-eye"))
        )
          continue;
        const before = stages(subject)[stat - 1];
        const next = Math.max(-6, Math.min(6, before + change));
        stages(subject)[stat - 1] = next;
        const named = `${called(subject)}'s ${STAT_NAMES[stat - 1]}`;
        if (next !== before)
          logs.push(
            `${named} ${next > before ? "rose" : "fell"}${Math.abs(next - before) > 1 ? " sharply" : ""}!`,
          );
        else if (!move.power)
          logs.push(
            `${named} won't go any ${change > 0 ? "higher" : "lower"}!`,
          );
      }
  }
  if (
    move.ailment &&
    target.hp > 0 &&
    !shield &&
    (!move.power || rng() * 100 < move.chance * secondary)
  ) {
    if (move.ailment === 6) {
      if (ability(target) !== "own-tempo") {
        target.confusion = 2 + integer(4, rng);
        logs.push(`${called(target)} became confused!`);
      }
    } else {
      const status = {
        1: "paralysis",
        2: "sleep",
        3: "freeze",
        4: "burn",
        5: "poison",
      }[move.ailment];
      if (applyStatus(target, status, rng, logs)) {
        if (move.effect === 34) target.toxic = 1;
        if (
          ability(target) === "synchronize" &&
          ["poison", "burn", "paralysis"].includes(status)
        )
          applyStatus(p, status, rng, logs);
      }
    }
  }
  if (
    move.flinch &&
    !shield &&
    ability(target) !== "inner-focus" &&
    rng() * 100 < move.flinch * secondary
  )
    target.flinch = true;
  if (
    inflicted > 0 &&
    p.held === "kingsrock" &&
    !move.flinch &&
    ability(target) !== "inner-focus" &&
    rng() < 0.1
  )
    target.flinch = true;
  if (!move.power && logs.length === said) logs.push("But nothing happened!");
}
export const VOLATILE = [
  "stages",
  "flinch",
  "confusion",
  "copiedAbility",
  "flashFire",
  "loafing",
  "attractedTo",
  "side",
];
export function clean(p) {
  for (const key of VOLATILE) delete p[key];
  if (p.toxic) p.toxic = 1;
  return p;
}
// What battle messages call each side. Two trainers get the same colours as
// the status screen.
const sides = (battle) =>
  battle.players?.[1]
    ? ["🔵", "🔴"]
    : ["", battle.mode === "wild" ? "Wild" : "Foe"];
export function round(battle, actions, rng = roll) {
  const names = sides(battle);
  battle.teams.forEach((team, i) => {
    for (const mon of team) if (names[i]) mon.side = names[i];
  });
  try {
    return play(battle, actions, rng);
  } finally {
    for (const mon of battle.teams.flat()) delete mon.side;
  }
}
function play(battle, actions, rng) {
  const logs = [];
  const chosen = actions.map((action, i) => {
    const team = battle.teams[i],
      p = team[battle.active[i]];
    if (action.kind === "switch") {
      const next = team[action.slot - 1];
      if (!next || next.hp <= 0 || action.slot - 1 === battle.active[i])
        throw new CommandError("Choose a different healthy party slot.");
      if (trapped(p, battle.teams[1 - i][battle.active[1 - i]]))
        throw new CommandError(
          "Your active Pokémon is trapped by the opponent's ability.",
        );
      return { priority: 6, action };
    }
    if (action.kind === "pass") return { priority: 7, action };
    const pick = selected(p, action.slot);
    return { ...pick, priority: pick.move.priority, action };
  });
  for (let i = 0; i < 2; i++) entered(battle, i, logs);
  const weather = () =>
    battle.teams.some((team, i) => {
      const p = team[battle.active[i]];
      return p.hp > 0 && ["air-lock", "cloud-nine"].includes(ability(p));
    })
      ? null
      : battle.weather;
  const tie = rng() < 0.5 ? 0 : 1;
  const speed = (i) => {
    const p = battle.teams[i][battle.active[i]];
    return effectiveSpeed(p, weather()) * stage(stages(p)[5]);
  };
  const order = [0, 1].sort(
    (a, b) =>
      chosen[b].priority - chosen[a].priority ||
      speed(b) - speed(a) ||
      (a === tie ? -1 : 1),
  );
  for (const i of order) {
    const pick = chosen[i],
      p = battle.teams[i][battle.active[i]],
      target = battle.teams[1 - i][battle.active[1 - i]];
    if (pick.action.kind === "switch") {
      if (ability(p) === "natural-cure") {
        p.status = null;
        delete p.toxic;
        delete p.sleepTurns;
      }
      const { side } = p;
      clean(p);
      if (side) p.side = side;
      battle.active[i] = pick.action.slot - 1;
      logs.push(
        `${called(p)}, come back! Go, ${called(battle.teams[i][battle.active[i]])}!`,
      );
      entered(battle, i, logs);
    } else if (pick.action.kind !== "pass")
      hit(p, target, pick, rng, logs, weather());
  }
  for (let i = 0; i < 2; i++) {
    const p = battle.teams[i][battle.active[i]];
    delete p.flinch;
    if (p.hp > 0 && ["poison", "burn"].includes(p.status)) {
      const lost = Math.max(
        1,
        Math.floor((stats(p)[0] * (p.toxic ?? 1)) / (p.toxic ? 16 : 8)),
      );
      p.hp = Math.max(0, p.hp - lost);
      if (p.toxic) p.toxic = Math.min(15, p.toxic + 1);
      logs.push(
        `${called(p)} lost ${lost} HP to its ${p.status === "burn" ? "burn" : "poison"}!`,
      );
    }
    if (
      p.hp > 0 &&
      weather() === "sand" &&
      !data.pokemon[p.species].types.some((t) =>
        ["rock", "ground", "steel"].includes(t),
      ) &&
      ability(p) !== "sand-veil"
    ) {
      const lost = Math.min(p.hp, Math.max(1, Math.floor(stats(p)[0] / 16)));
      p.hp -= lost;
      logs.push(`${called(p)} lost ${lost} HP to the sandstorm!`);
    }
    endAbility(p, weather(), rng, logs);
    if (p.hp <= 0) {
      logs.push(`${called(p)} fainted!`);
      const next = battle.teams[i].findIndex((mon) => mon.hp > 0);
      if (next >= 0) {
        battle.active[i] = next;
        entered(battle, i, logs);
        logs.push(
          i || battle.players?.[1]
            ? `${called(battle.teams[i][next])} was sent out!`
            : `Go, ${called(battle.teams[i][next])}!`,
        );
      }
    }
  }
  battle.turn++;
  const alive = battle.teams.map((t) => t.some((p) => p.hp > 0));
  battle.result =
    !alive[0] && !alive[1]
      ? "draw"
      : !alive[0]
        ? 1
        : !alive[1]
          ? 0
          : battle.turn >= 100
            ? "draw"
            : null;
  return logs;
}
