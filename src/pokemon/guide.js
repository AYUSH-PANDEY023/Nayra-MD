// "What next" guidance. Reads a trainer's save and current battle and picks the
// one to three commands that make sense now. A reply prints these steps and uses
// the same commands as its buttons, so the text and the buttons always agree.
import { code, duration } from "../economy/format.js";
import {
  available,
  data,
  EGGS,
  GYMS,
  keyOf,
  label,
  moveName,
  speciesName,
  title,
  moveTitle,
  SHOP,
  STARTERS,
  stats,
} from "./catalog.js";
import { ai, catchChance, damage, effectiveness } from "./battle.js";
import { anItem, itemName } from "./format.js";
import { immune, trapped } from "./abilities.js";
import { evolutionsFor } from "./evolution.js";
import { achievements, compatible, hasField, reachable } from "./adventure.js";
import { mention, profileKey } from "./player.js";
import {
  beaten,
  CAMPAIGN_GYMS,
  HELD,
  LEAGUE,
  MACHINES,
  QUESTS,
  TRAINERS,
  WORLD,
} from "./world.js";

const EXPLORE_MS = 60_000,
  CENTER_MS = 300_000,
  DAY_MS = 86_400_000;
// A step's `typed` is shown in the text when its button's command has an ID.
// Buttons that spend, use or change something of the trainer who was advised.
const OWN = { onlyActor: true };
const step = (say, command, button, extra = {}) => ({
  say,
  command,
  button: button.slice(0, 40),
  ...extra,
});
const nc = (amount) => `${amount.toLocaleString("en-US")} NC`;
export const percent = (chance) => `${Math.max(1, Math.round(chance * 100))}%`;
const nameOf = (id) => WORLD[id].name;

/* ---------- Battles ---------- */

// Expected damage of one move. luck 0.5 is an average hit and 0.999 the
// strongest normal hit. Works on copies, so asking never changes the battle.
function strike(from, to, move, weather, luck = 0.5) {
  if (!move.power) return 0;
  const attacker = structuredClone(from),
    target = structuredClone(to);
  if (immune(target, move, effectiveness(move.type, target), [])) return 0;
  const [low = 1, high = 1] = move.hits ?? [];
  const hits = luck > 0.9 ? high : (low + high) / 2;
  const amount =
    damage(attacker, target, move, () => luck, weather).amount * hits;
  // False Swipe always leaves 1 HP.
  return move.effect === 102 ? Math.min(amount, to.hp - 1) : amount;
}
const attacks = (from, to, weather) =>
  from.moves.flatMap((slot, i) => {
    const move = data.moves[slot.id];
    if (!(slot.pp > 0) || !move.power) return [];
    const usual = strike(from, to, move, weather);
    if (usual <= 0) return [];
    return [
      {
        slot: i + 1,
        name: moveTitle(move.name),
        usual: usual * (Math.min(100, move.accuracy) / 100),
        most: strike(from, to, move, weather, 0.999),
        effect: effectiveness(move.type, to),
      },
    ];
  });
const strongest = (moves) =>
  [...moves].sort((a, b) => b.usual - a.usual)[0] ?? null;
const incoming = (foe, mon, weather) => {
  const slot = foe.moves[ai(foe, mon).slot - 1];
  return slot ? strike(foe, mon, data.moves[slot.id], weather, 0.999) : 0;
};
// The best healthy teammate that can take this many hits and fight back, or
// null. Coming in costs one hit, so with only one hit left it would have to
// switch out again right away.
function backup(b, side, hits) {
  const lead = b.teams[side][b.active[side]],
    foe = b.teams[1 - side][b.active[1 - side]];
  if (trapped(lead, foe)) return null;
  return (
    b.teams[side]
      .map((mon, i) => {
        if (i === b.active[side] || mon.hp <= 0) return null;
        const hit = incoming(foe, mon, b.weather);
        const best = strongest(attacks(mon, foe, b.weather));
        if (!best || hit * hits >= mon.hp) return null;
        return {
          mon,
          slot: i + 1,
          score: Math.min(1, best.usual / foe.hp) + 1 - hit / mon.hp,
        };
      })
      .filter(Boolean)
      .sort((x, y) => y.score - x.score)[0] ?? null
  );
}
const effectText = (move) =>
  move.effect > 1
    ? " It's super effective!"
    : move.effect < 1
      ? " It's resisted, but it's your best option."
      : "";

// The cheapest owned ball with a good chance, otherwise the best chance.
// Master Balls are kept for legendaries.
export function bestBall(p, wild, now) {
  const owned = Object.keys(SHOP)
    .filter((id) => SHOP[id].ball && p.bag[id] > 0)
    .map((id) => ({
      id,
      chance: catchChance(id, wild, { now, rng: () => 0.5 }),
      price: SHOP[id].price / SHOP[id].gives,
    }));
  const rare = data.pokemon[wild.species].legendary;
  const usual = owned.filter(
    ({ id }) => id !== "curseball" && (rare || id !== "masterball"),
  );
  const balls = usual.length ? usual : owned;
  return (
    balls
      .filter((ball) => ball.chance >= 0.5)
      .sort((a, b) => a.price - b.price)[0] ??
    balls.sort((a, b) => b.chance - a.chance || a.price - b.price)[0] ??
    null
  );
}

// The ball to offer beside the moves: once the wild Pokémon is down to half its
// HP, where its bar turns yellow, or earlier if the chance is already good.
export function readyBall(p, b, now) {
  if (b.mode !== "wild" || (p.party.length === 6 && p.pc.length >= 200))
    return null;
  const wild = b.teams[1][b.active[1]];
  const ball = bestBall(p, wild, now);
  return ball && (wild.hp <= stats(wild)[0] / 2 || ball.chance >= 0.5)
    ? ball
    : null;
}
export const throwLabel = ({ id, chance }) =>
  `🔴 Throw ${itemName(id)} · ${percent(chance)}`;

// Which battle menu a command opens: "fight", "bag" or "team", if any.
export function battleMenu({ command, args = [] }) {
  const [sub, choice] = args;
  if (command === "switch") return sub ? null : "team";
  if (!["battle", "ranked", "catch"].includes(command)) return null;
  if (["bag", "items", "balls", "pokeballs"].includes(sub)) return "bag";
  if (choice) return null;
  if (sub === "item" || sub === "use") return "bag";
  if (sub === "fight") return "fight";
  return ["switch", "switches", "pokemon"].includes(sub) ? "team" : null;
}
// The cheapest potion that keeps a Pokémon standing after the next hit.
const potion = (p, mon, hit) =>
  Object.keys(SHOP)
    .filter((id) => SHOP[id].heal && p.bag[id] > 0)
    .sort((a, b) => SHOP[a].price - SHOP[b].price)
    .find((id) => Math.min(stats(mon)[0], mon.hp + SHOP[id].heal) > hit * 1.5);
const patchUp = (mon, id) =>
  step(
    `*${label(mon)}* could faint on the next hit. Use ${anItem(id, true)}, it takes your turn.`,
    `battle item ${id}`,
    `Use ${itemName(id)}`,
    OWN,
  );

function wildSteps(p, b, now) {
  const lead = b.teams[0][b.active[0]],
    wild = b.teams[1][b.active[1]];
  const name = label(wild);
  const moves = attacks(lead, wild, b.weather);
  const strong = strongest(moves),
    gentle = strongest(moves.filter((move) => move.most < wild.hp));
  const hit = incoming(wild, lead, b.weather);
  const danger = hit >= lead.hp;
  const spare = danger || !strong ? backup(b, 0, strong ? 2 : 1) : null;
  const ball = bestBall(p, wild, now);
  const full = p.party.length === 6 && p.pc.length >= 200;
  // Catching gives no XP, so a team that needs levels should win instead.
  const goal = storyGoal(p);
  const training =
    p.party.length >= 3 &&
    goal?.kind === "trainer" &&
    !strongEnough(p, goal.id) &&
    !(p.party.length < 6 && ball?.chance >= 0.5);
  const known = p.dex.includes(wild.species) && p.party.length >= 3;
  const steps = [];
  if (spare && !(ball?.chance >= 0.6))
    steps.push(
      step(
        `*${label(lead)}* ${strong ? "could faint on the next hit" : `can't hurt *${name}*`}. Switch to *${label(spare.mon)}*.`,
        `switch ${spare.slot}`,
        `Switch to ${label(spare.mon)}`,
        OWN,
      ),
    );
  const cure =
    danger &&
    !spare &&
    strong &&
    strong.usual < wild.hp &&
    !(ball?.chance >= 0.5)
      ? potion(p, lead, hit)
      : null;
  if (cure) steps.push(patchUp(lead, cure));
  const beat = (say) =>
    step(
      `${say} with *${strong.name}*.${effectText(strong)}`,
      `catch fight ${strong.slot}`,
      `Attack: ${strong.name}`,
      OWN,
    );
  const leave = (say) => step(say, "prun", "Flee encounter", OWN);
  const toss = (say) =>
    step(
      `${say} Your chance is *${percent(ball.chance)}*.`,
      `throw ${ball.id}`,
      throwLabel(ball),
      OWN,
    );
  if (!strong) {
    // Out of attacks: a ball or the way out is all that's left.
    if (ball && !full) steps.push(toss(`Throw ${anItem(ball.id, true)}.`));
    steps.push(
      leave(`*${label(lead)}* has no attack that works here. Leave and heal.`),
    );
  } else if (full)
    steps.push(beat(`Your party and PC are full, so beat *${name}* for XP`));
  else if (!ball) {
    if (p.coins >= SHOP.pokeball.price)
      steps.push(
        step(
          `You have no Poké Balls. Buy ${SHOP.pokeball.gives} for ${nc(SHOP.pokeball.price)} and come right back.`,
          "pbuy pokeball",
          "Buy Poké Balls",
          { ...OWN, guard: undefined },
        ),
      );
    steps.push(beat(`Beat *${name}* for XP and 100 NC`));
  } else if (known || training) {
    steps.push(
      beat(
        known
          ? `You already have *${name}*, so beat it for XP and 100 NC`
          : `Your team needs XP, and only winning gives it. Beat *${name}*`,
      ),
      toss(known ? "Or catch another one." : "Or catch it for your Pokédex."),
    );
  } else if (danger && !spare && ball.chance < 0.25)
    steps.push(
      leave(
        `*${label(lead)}* could faint on the next hit, and *${name}* is hard to catch right now. Leave, heal and try another one.`,
      ),
      toss(`Or risk it and throw ${anItem(ball.id, true)}.`),
    );
  else if (
    ball.chance >= 0.5 ||
    danger ||
    !gentle ||
    wild.hp <= stats(wild)[0] * 0.3
  )
    steps.push(toss(`Throw ${anItem(ball.id, true)} now!`));
  else
    steps.push(
      step(
        `Weaken *${name}* first with *${gentle.name}*. Less HP makes it easier to catch.`,
        `catch fight ${gentle.slot}`,
        `Weaken: ${gentle.name}`,
        OWN,
      ),
      toss(`Or throw ${anItem(ball.id, true)} right away.`),
    );
  if (danger && !spare && !steps.some((item) => item.command === "prun"))
    steps.push(
      leave(
        `Too risky? *${label(lead)}* could faint, and you can always leave.`,
      ),
    );
  return steps.slice(0, 3);
}

function battleSteps(p, b, c, now) {
  const side = b.players.indexOf(c.actor);
  const other = b.players[1 - side];
  if (b.pending) {
    const left = duration(b.expires - now);
    return [
      step(
        `${mention(c, b.players[1])}, accept the challenge within ${left}.`,
        "battle accept",
        "Accept battle",
        { user: b.players[1] },
      ),
      step("Not now? Turn it down.", "battle decline", "Decline", {
        user: b.players[1],
      }),
      step(
        `${mention(c, b.players[0])} can still take the challenge back.`,
        "battle cancel",
        "Cancel challenge",
        { user: b.players[0] },
      ),
    ];
  }
  if (b.picks[side])
    return [
      step(
        `Your move is locked in. ${mention(c, other)}, pick yours.`,
        "battle fight",
        "⚔️ Fight",
        { public: true, guard: undefined },
      ),
      step(
        "No answer for 90 seconds? You can claim the win.",
        "battle claim",
        "Claim timeout win",
      ),
    ];
  // Two people playing: explain the turn, but don't pick a side's move for it.
  if (other)
    return [
      step(
        `${mention(c, b.players[0])} and ${mention(c, b.players[1])}, each pick a move from 1 to 4. The turn plays once both are in.`,
        "battle fight 1",
        "",
        { plain: true },
      ),
    ];
  if (b.mode === "wild") return wildSteps(p, b, now);
  const lead = b.teams[0][b.active[0]],
    foe = b.teams[1][b.active[1]];
  const strong = strongest(attacks(lead, foe, b.weather));
  const hit = incoming(foe, lead, b.weather);
  const danger = hit >= lead.hp;
  // Knocking the other one out is better than leaving.
  const wins = strong?.usual >= foe.hp;
  const spare =
    (danger && !wins) || !strong ? backup(b, 0, strong ? 2 : 1) : null;
  const cure =
    danger && !spare && strong && !wins ? potion(p, lead, hit) : null;
  return [
    ...(cure ? [patchUp(lead, cure)] : []),
    ...(spare
      ? [
          step(
            strong
              ? `*${label(lead)}* could faint on the next hit. Switch to *${label(spare.mon)}*.`
              : `*${label(lead)}* can't hurt *${label(foe)}*. Switch to *${label(spare.mon)}*.`,
            `battle switch ${spare.slot}`,
            `Switch to ${label(spare.mon)}`,
            OWN,
          ),
        ]
      : []),
    step(
      strong
        ? `Attack *${label(foe)}* with *${strong.name}*.${effectText(strong)}`
        : "Pick any move to keep going.",
      `battle fight ${strong?.slot ?? (lead.moves.findIndex((m) => m.pp > 0) + 1 || 1)}`,
      strong ? `Attack: ${strong.name}` : "Attack",
      OWN,
    ),
  ];
}

/* ---------- Story ---------- */

const topLevel = (trainer) =>
  Math.max(...trainer.team.map(([, level]) => level));
const healthy = (p) => p.party.filter((mon) => mon.hp > 0);
const bestLevel = (p) =>
  Math.max(
    0,
    ...(healthy(p).length ? healthy(p) : p.party).map((m) => m.level),
  );
// Teammates of a similar level make up for a few missing levels.
const support = (p) =>
  Math.min(
    3,
    Math.max(
      0,
      healthy(p).filter((mon) => mon.level >= bestLevel(p) - 5).length - 1,
    ),
  );
// After a loss, the next try needs two more levels than the last one had.
const levelFor = (p, id) =>
  Math.max(
    topLevel(TRAINERS[id]) - support(p),
    p.rpg.lostTo?.id === id ? Math.min(100, p.rpg.lostTo.level + 2) : 0,
  );
const strongEnough = (p, id) => bestLevel(p) >= levelFor(p, id);

// Shortest path of location IDs from here, or null.
function route(p, arrived, open = true) {
  const queue = [[p.rpg.location]],
    seen = new Set([p.rpg.location]);
  while (queue.length) {
    const path = queue.shift();
    if (arrived(path.at(-1))) return path;
    for (const id of WORLD[path.at(-1)].exits)
      if (!seen.has(id) && (!open || reachable(p, id))) {
        seen.add(id);
        queue.push([...path, id]);
      }
  }
  return null;
}

// The next thing the story needs, with the way there: a trainer to beat, a quest
// reward to claim, a place to visit or species to collect.
export function storyGoal(p) {
  const walk = (to, goal, depth) => {
    const open = route(p, (id) => id === to);
    if (open) return { ...goal, path: open };
    const way = route(p, (id) => id === to, false);
    const lock = way?.find((id) => id !== p.rpg.location && !reachable(p, id));
    if (!lock || depth > 12) return null;
    const { field } = WORLD[lock];
    if (field && !hasField(p, field)) return unlock(field, depth + 1);
    return p.rpg.badges.length < 8
      ? face(CAMPAIGN_GYMS[p.rpg.badges.length], depth + 1)
      : null;
  };
  const face = (id, depth) => {
    const trainer = TRAINERS[id];
    if (depth > 12) return null;
    if (trainer.prerequisite && !beaten(p, trainer.prerequisite))
      return face(trainer.prerequisite, depth + 1);
    if (trainer.field && !hasField(p, trainer.field))
      return unlock(trainer.field, depth + 1);
    return walk(trainer.location, { kind: "trainer", id }, depth);
  };
  const unlock = (field, depth) => {
    const [id, quest] = Object.entries(QUESTS).find(([, q]) =>
      Object.keys(q.items).some((item) => MACHINES[item]?.field === field),
    );
    const { species = 0, visit, trainers = [] } = quest.needs;
    if (quest.test(p))
      return walk(quest.location, { kind: "quest", id }, depth);
    const rival = trainers.find((name) => !beaten(p, name));
    if (rival) return face(rival, depth + 1);
    if (visit && !p.rpg.visited.includes(visit))
      return walk(visit, { kind: "visit", id }, depth);
    return {
      kind: "collect",
      id,
      field,
      count: species - p.dex.length,
      path: [p.rpg.location],
    };
  };
  const next =
    CAMPAIGN_GYMS[p.rpg.badges.length] ??
    ["rival-final"].find((id) => !beaten(p, id)) ??
    (p.rpg.champion ? undefined : LEAGUE[p.rpg.league]) ??
    ["aqua-scout", "magma-admin", "sky-guardian", "frontier-brain"].find(
      (id) => !beaten(p, id),
    );
  return next ? face(next, 0) : null;
}

/* ---------- Everything outside battles ---------- */

const dailyReady = ({ p, now }) => !p.daily || now - p.daily >= DAY_MS;
const ballCount = (p) =>
  Object.keys(SHOP).reduce(
    (sum, id) => sum + (SHOP[id].ball ? (p.bag[id] ?? 0) : 0),
    0,
  );
const daily = () =>
  step("Collect your free daily 1,500 NC.", "pdaily", "Daily 1,500 NC");
const buyBalls = (say = "You have no Poké Balls.") =>
  step(
    `${say} ${SHOP.pokeball.gives} cost ${nc(SHOP.pokeball.price)}.`,
    "pbuy pokeball",
    "Buy Poké Balls",
    OWN,
  );

// Meets the next wild Pokémon: here if this place suits the team, else anywhere.
function find({ p, now, place, crowded }, say) {
  const left = p.spawned ? EXPLORE_MS - (now - p.spawned) : 0;
  const level = bestLevel(p);
  const local =
    place.wild && place.levels[1] >= level - 8 && place.levels[0] <= level + 8;
  const note = crowded
    ? " Another battle is running in this chat, so wait until it ends."
    : left > 0
      ? ` Ready in ${duration(left)}.`
      : "";
  return step(
    `${say ?? (local ? `Look for wild Pokémon in *${place.name}*.` : "Find a wild Pokémon.")}${note}`,
    local ? "explore" : "spawnpokemon",
    local ? "Explore here" : "Find a wild Pokémon",
    { again: Boolean(note) },
  );
}
// Small teams grow first. New trainers are sent where easy Pokémon live.
function teammate(s) {
  const { p } = s,
    level = bestLevel(p);
  const goal =
    p.party.length === 1
      ? "catch your first teammate"
      : "catch one more teammate. A team of three is much safer";
  const here = find(s, `Look for a wild Pokémon and ${goal}.`);
  if (here.command === "explore" || level > 20) return [here];
  const path = route(
    p,
    (id) =>
      WORLD[id].wild &&
      WORLD[id].levels[1] <= level + 4 &&
      WORLD[id].levels[0] >= level - 10,
  );
  return path && path.length <= 3
    ? [
        hop(
          path,
          `Easy Pokémon live in *${nameOf(path.at(-1))}*. Go there and ${goal}.`,
        ),
        find(s, "Or meet a random wild Pokémon right here."),
      ]
    : [here];
}
const hop = (path, say) =>
  step(
    `${say}${path.length > 2 ? ` Next stop: *${nameOf(path[1])}*.` : ""}`,
    `travel ${path[1]}`,
    `Go to ${nameOf(path[1])}`,
    OWN,
  );

function healing({ p, now, place }, always = false) {
  const team = p.party.map((mon, i) => ({
    mon,
    slot: i + 1,
    ratio: mon.hp / stats(mon)[0],
  }));
  const lead = team.find(({ mon }) => mon.hp > 0),
    down = team.filter(({ mon }) => mon.hp <= 0);
  // Status moves alone can't win, so only attacks count.
  const tired =
    lead &&
    !lead.mon.moves.some((move) => move.pp > 0 && data.moves[move.id].power);
  const weak = !lead || lead.ratio < 0.35 || tired;
  const hurt = down.length > 0 || team.some(({ ratio }) => ratio < 0.7);
  const urgent = weak || down.length * 2 >= team.length;
  if (!(urgent || ((always || place.center) && hurt))) return [];
  const state = lead
    ? weak
      ? `*${label(lead.mon)}* ${tired ? "has no attacks left" : "is badly hurt"}.`
      : "Your team is hurt."
    : "Your whole party has fainted.";
  const steps = [];
  const left = p.healed ? CENTER_MS - (now - p.healed) : 0;
  if (place.center && left <= 0)
    return [
      step(
        `${state} Heal everyone here for free.`,
        "heal center",
        "Heal for free",
      ),
    ];
  const potion = ["potion", "superpotion", "fullrestore"].find(
    (id) => p.bag[id] > 0,
  );
  // The center is free again within five minutes, so waiting beats spending.
  const reopens = step(
    `${lead ? "The" : `${state} The`} free Pokémon Center opens again in ${duration(left)}.`,
    "heal center",
    "Heal for free",
    { again: true },
  );
  if (place.center && !lead) steps.push(reopens);
  if (lead && lead.ratio < 0.7 && potion)
    steps.push(
      step(
        `${state} Use ${anItem(potion, true)} on it.`,
        `heal ${potion} ${lead.slot}`,
        `Use ${itemName(potion)}`,
        OWN,
      ),
    );
  if (down.length && (p.bag.revive > 0 || p.bag.maxrevive > 0))
    steps.push(
      step(
        `Revive *${label(down[0].mon)}*.`,
        `previve ${down[0].slot}`,
        `Revive ${label(down[0].mon)}`,
        OWN,
      ),
    );
  if (place.center) {
    if (steps.length === 1 && !lead && p.coins >= SHOP.revive.price)
      steps.push(
        step(
          `In a hurry? Buy a Revive for ${nc(SHOP.revive.price)}.`,
          "pbuy revive",
          "Buy a Revive",
          OWN,
        ),
      );
    if (lead) steps.push(reopens);
  } else {
    const path = route(p, (id) => WORLD[id].center);
    if (path)
      steps.push(
        hop(
          path,
          `${steps.length ? "Or heal" : `${state} Heal`} for free in *${nameOf(path.at(-1))}*.`,
        ),
      );
  }
  return steps;
}

function hatch({ p }) {
  const ready = p.eggs.findIndex((egg) => egg.steps >= EGGS[egg.type].steps);
  return ready < 0
    ? []
    : [
        step(
          `Your *${p.eggs[ready].type}* egg is ready to hatch!`,
          `egg hatch ${ready + 1}`,
          "Hatch ready egg",
          { guard: ["e", p.eggs[ready].id] },
        ),
      ];
}
const claimable = (p, id) =>
  !p.rpg.completed.includes(id) && QUESTS[id].test(p);
const questHere = ({ p }) =>
  Object.keys(QUESTS)
    .filter((id) => claimable(p, id) && QUESTS[id].location === p.rpg.location)
    .map((id) =>
      step(
        `Quest done! Claim ${nc(QUESTS[id].reward)} and ${Object.keys(QUESTS[id].items).join(", ")}.`,
        `quests claim ${id}`,
        "Claim quest reward",
        OWN,
      ),
    );

function evolve({ p, now }, slots = p.party.map((_, i) => i)) {
  for (const i of slots) {
    const mon = p.party[i];
    const targets = [
      ...new Set(evolutionsFor(mon, p, { now }).map((rule) => rule.to)),
    ].map((id) => data.pokemon[id].name);
    if (targets.length)
      return [
        step(
          `*${label(mon)}* can evolve into *${title(targets[0])}*!`,
          `evolve ${i + 1}${targets.length > 1 ? ` ${targets[0]}` : ""}`,
          `Evolve ${label(mon)}`,
          OWN,
        ),
      ];
  }
  return [];
}
const moveValue = (mon, id) => {
  const move = data.moves[id];
  return (
    move.power *
    (Math.min(100, move.accuracy) / 100) *
    (data.pokemon[mon.species].types.includes(move.type) ? 1.5 : 1)
  );
};
// A recently unlocked attack that is clearly better than what the Pokémon knows.
function learn({ p }, slots = p.party.map((_, i) => i), recent = 3) {
  for (const i of slots) {
    const mon = p.party[i];
    const [best] = available(mon)
      .filter(
        ([level, id]) =>
          level >= mon.level - recent &&
          data.moves[id].power &&
          !mon.moves.some((move) => move.id === id),
      )
      .map(([, id]) => ({ id, value: moveValue(mon, id) }))
      .sort((a, b) => b.value - a.value);
    if (!best) continue;
    const name = data.moves[best.id].name;
    const free = mon.moves.length < 4;
    const [worst] = mon.moves
      .map((move, slot) => ({ slot, value: moveValue(mon, move.id) }))
      .sort((a, b) => a.value - b.value);
    if (!free && best.value < worst.value + 15) continue;
    return [
      step(
        free
          ? `*${label(mon)}* can learn *${moveName(best.id)}*.`
          : `*${label(mon)}* can learn *${moveName(best.id)}* in place of *${moveName(mon.moves[worst.slot].id)}*.`,
        `learn ${i + 1} ${name}${free ? "" : ` ${worst.slot + 1}`}`,
        `Learn ${moveName(best.id)}`,
        OWN,
      ),
    ];
  }
  return [];
}

// A PC Pokémon that is much stronger than the weakest one in the party.
function roster({ p }) {
  if (!p.pc.length) return [];
  const best = strongestIndex(p.pc),
    star = p.pc[best];
  const weak = p.party.reduce(
    (low, mon, i) => (mon.level < p.party[low].level ? i : low),
    0,
  );
  if (p.party.length < 6)
    return star.level >= bestLevel(p) - 8
      ? [
          step(
            `Your party has room. Add *${label(star)}* (Lv.${star.level}) from your PC.`,
            `t2party ${best + 1}`,
            `Add ${label(star)}`,
            OWN,
          ),
        ]
      : [];
  return star.level >= p.party[weak].level + 8
    ? [
        step(
          `*${label(star)}* (Lv.${star.level}) in your PC is much stronger than *${label(p.party[weak])}* (Lv.${p.party[weak].level}). Make room for it.`,
          `t2pc ${weak + 1}`,
          `Rest ${label(p.party[weak])}`,
          OWN,
        ),
      ]
    : [];
}

function battleTrainer(s, id) {
  const { p, crowded } = s;
  const trainer = TRAINERS[id],
    [who, badge] = trainer.name.split(" · "),
    level = `Lv.${topLevel(trainer)}`;
  const note = crowded
    ? " Another battle is running in this chat, so wait until it ends."
    : "";
  if (CAMPAIGN_GYMS.includes(id))
    return step(
      `Challenge *${who}* (${level}) for the *${badge}*.${note}`,
      "pgym challenge",
      `Challenge ${who}`,
      { again: Boolean(note) },
    );
  if (LEAGUE.includes(id))
    return step(
      `Challenge *${who}* (${level}), League match ${p.rpg.league + 1} of ${LEAGUE.length}.${note}`,
      "league challenge",
      `Challenge ${who}`,
      { again: Boolean(note) },
    );
  return step(
    `Battle *${trainer.name}* (${level}) for ${nc(trainer.reward)}.${note}`,
    `trainer ${id}`,
    `Battle ${trainer.name}`,
    { again: Boolean(note) },
  );
}
function localTrainer(s) {
  const id = s.place.trainer,
    trainer = TRAINERS[id];
  return trainer &&
    !beaten(s.p, id) &&
    (!trainer.prerequisite || beaten(s.p, trainer.prerequisite)) &&
    strongEnough(s.p, id)
    ? [battleTrainer(s, id)]
    : [];
}

function story(s) {
  const { p, c } = s;
  const goal = storyGoal(p);
  if (!goal)
    return [
      ...(c.isGroup && p.rpg.champion
        ? [
            step(
              "You finished the story! Try a co-op raid.",
              "raid",
              "Co-op raid",
            ),
          ]
        : []),
      step(
        "See how you rank against other trainers.",
        "ranked top",
        "Ranked standings",
      ),
    ];
  const quest = QUESTS[goal.id];
  if (goal.kind === "collect")
    return [
      find(
        s,
        `Catch ${goal.count} more new species for *${quest.name}*. You get the *${goal.field} HM*, which opens the way.`,
      ),
    ];
  const trainer = TRAINERS[goal.id];
  const who = trainer?.name.split(" · ")[0];
  const steps = [];
  const again = p.rpg.lostTo?.id === goal.id;
  if (goal.kind === "trainer" && !strongEnough(p, goal.id))
    steps.push(
      find(
        s,
        `${again ? `*${who}* won last time, so train to Lv.${levelFor(p, goal.id)} and try again.` : `Train to about Lv.${levelFor(p, goal.id)}. *${who}* is next with Lv.${topLevel(trainer)}.`} Your best is Lv.${bestLevel(p)}.`,
      ),
    );
  if (goal.path.length > 1)
    steps.push(
      hop(
        goal.path,
        `Travel to *${nameOf(goal.path.at(-1))}* ${
          goal.kind === "trainer"
            ? `to face *${who}*`
            : goal.kind === "quest"
              ? "to claim your quest reward"
              : `for *${quest.name}*`
        }.`,
      ),
    );
  else if (goal.kind === "trainer") steps.push(battleTrainer(s, goal.id));
  return steps;
}

function general(s) {
  const { p } = s;
  if (!healthy(p).length)
    return [...healing(s), ...(dailyReady(s) ? [daily()] : [])];
  const steps = [
    ...healing(s),
    ...hatch(s),
    ...questHere(s),
    ...evolve(s),
    ...learn(s),
    ...roster(s),
  ];
  if (!ballCount(p))
    steps.push(
      ...(p.coins >= SHOP.pokeball.price
        ? [buyBalls()]
        : dailyReady(s)
          ? [daily()]
          : [find(s, "Beat wild Pokémon to earn 100 NC each for Poké Balls.")]),
    );
  if (p.party.length < 3) steps.push(...teammate(s));
  steps.push(...localTrainer(s), ...story(s), find(s));
  if (dailyReady(s)) steps.push(daily());
  return steps;
}

const partySlot = (p, slot) =>
  /^[1-6]$/.test(slot ?? "") && Number(slot) <= p.party.length
    ? Number(slot)
    : null;
const view = (p, slot, where = "party") => {
  const mon = p[where][slot - 1];
  return step(
    `See *${label(mon)}*: stats, moves and held item.`,
    where === "party" ? `party ${slot}` : `pokemonstats ${slot} pc`,
    `See ${label(mon)}`,
    OWN,
  );
};
const strongestIndex = (list) =>
  list.reduce((best, mon, i) => (mon.level > list[best].level ? i : best), 0);

// Using something that was just bought.
function useItem(s, id) {
  const { p, now } = s,
    item = SHOP[id];
  if (!item || !(p.bag[id] > 0)) return [];
  if (item.ball)
    return [find(s, `You're stocked up. Find a wild Pokémon to catch.`)];
  if (item.revive) {
    const slot = p.party.findIndex((mon) => mon.hp <= 0) + 1;
    return slot
      ? [
          step(
            `Revive *${label(p.party[slot - 1])}*.`,
            `previve ${slot}`,
            `Revive ${label(p.party[slot - 1])}`,
            OWN,
          ),
        ]
      : [];
  }
  if (item.heal || item.cures) {
    const slot =
      p.party.findIndex(
        (mon) =>
          mon.hp > 0 &&
          (item.cures
            ? mon.status === item.cures
            : mon.hp < stats(mon)[0] * 0.9),
      ) + 1;
    return slot
      ? [
          step(
            `Use it on *${label(p.party[slot - 1])}*.`,
            `heal ${id} ${slot}`,
            `Use ${id}`,
            OWN,
          ),
        ]
      : [];
  }
  if (id === "rarecandy") {
    const slot =
      p.party.findIndex(
        (mon) =>
          mon.level < 100 && !(mon.candyAt && now - mon.candyAt < 21_600_000),
      ) + 1;
    return slot
      ? [
          step(
            `Give it to *${label(p.party[slot - 1])}* for one level.`,
            `useitem rarecandy ${slot}`,
            "Use Rare Candy",
            OWN,
          ),
        ]
      : [];
  }
  if (item.stone) {
    for (const [i, mon] of p.party.entries()) {
      const [rule] = evolutionsFor(mon, p, { item: item.stone, now });
      if (rule)
        return [
          step(
            `Evolve *${label(mon)}* into *${speciesName(rule.to)}*.`,
            `useitem ${id} ${i + 1} ${data.pokemon[rule.to].name}`,
            `Evolve ${label(mon)}`,
            OWN,
          ),
        ];
    }
    return [];
  }
  const machine = MACHINES[id];
  if (machine) {
    const i = p.party.findIndex(
      (mon) =>
        data.pokemon[mon.species].tms.includes(machine.move) &&
        !mon.moves.some((move) => move.id === machine.move),
    );
    if (i < 0) return [];
    const mon = p.party[i];
    const [worst] = mon.moves
      .map((move, slot) => ({ slot, value: moveValue(mon, move.id) }))
      .sort((a, b) => a.value - b.value);
    const full = mon.moves.length === 4;
    return [
      step(
        `Teach it to *${label(mon)}*${full ? ` in place of *${moveName(mon.moves[worst.slot].id)}*` : ""}.`,
        `teach ${i + 1} ${id}${full ? ` ${worst.slot + 1}` : ""}`,
        `Teach ${label(mon)}`,
        OWN,
      ),
    ];
  }
  return HELD[id] && !p.party[0].held
    ? [
        step(
          `Let *${label(p.party[0])}* hold it.`,
          `helditem 1 ${id}`,
          `Give to ${label(p.party[0])}`,
          OWN,
        ),
      ]
    : [];
}

function eggSteps(s) {
  const { p, now, c } = s;
  if (c.args[0] === "hatch" && !c.failed && s.hatched)
    return [view(p, s.hatched.slot, s.hatched.where)];
  if (hatch(s).length) return [];
  if (!p.eggs.length)
    return p.coins >= EGGS.normal.price
      ? [
          step(
            `Buy a normal egg for ${nc(EGGS.normal.price)}.`,
            "egg buy normal",
            "Buy a normal egg",
            OWN,
          ),
        ]
      : dailyReady(s)
        ? [daily()]
        : [find(s, "Beat wild Pokémon to earn NC for an egg.")];
  const left = p.stepped ? EXPLORE_MS - (now - p.stepped) : 0;
  return [
    step(
      `Walk your eggs for +100 steps. Travelling and winning battles add steps too.${left > 0 ? ` Ready in ${duration(left)}.` : ""}`,
      "egg step",
      "Take a step",
      { again: left > 0 },
    ),
  ];
}

function whereToFind(s, id) {
  const { p, place } = s;
  const wild = data.pokemon[id];
  if (p.dex.includes(id)) return [];
  if (place.wild?.includes(id))
    return [
      find(s, `*${speciesName(id)}* lives right here in *${place.name}*.`),
    ];
  const path = route(p, (at) => WORLD[at].wild?.includes(id));
  if (path)
    return [
      hop(path, `*${speciesName(id)}* lives in *${nameOf(path.at(-1))}*.`),
    ];
  return p.coins >= 50_000
    ? [
        step(
          `Meet *${speciesName(id)}* right away for 50,000 NC.`,
          `spawnpokemon ${wild.name}`,
          `Find ${speciesName(id)}`,
          OWN,
        ),
      ]
    : [];
}

async function gymSteps(tx, s) {
  const { p, c, crowded } = s;
  if (!c.isGroup || crowded) return [];
  if (bestLevel(p) + support(p) < 25)
    return [
      find(s, "Group gym leaders start at Lv.25, so train a little first."),
    ];
  const lead = healthy(p)[0];
  if (!lead) return [];
  const open = [];
  for (const [type, species] of Object.entries(GYMS)) {
    const gym = await tx.get(`gym:${c.chat}:${type}`);
    if (gym?.holder === c.actor) continue;
    const foe = gym?.defender ?? { species };
    open.push({
      type,
      edge: Math.max(
        ...data.pokemon[lead.species].types.map((t) => effectiveness(t, foe)),
      ),
    });
  }
  const best = open.sort((a, b) => b.edge - a.edge)[0];
  return best
    ? [
        step(
          `Challenge the *${best.type}* gym${best.edge > 1 ? `. *${label(lead)}* has the type advantage` : ""}.`,
          `gymchallenge ${best.type}`,
          `Challenge ${best.type} gym`,
          OWN,
        ),
      ]
    : [];
}

async function tournamentSteps(tx, { c, now }) {
  if (!c.isGroup) return [];
  const t = await tx.get(`tournament:${c.chat}`);
  if (!t || t.expires <= now || t.winner)
    return [
      step(
        "Open a tournament for this group.",
        "tournament create",
        "Create tournament",
      ),
    ];
  if (t.started)
    return [
      step(
        `${t.queue[0].map((actor) => mention(c, actor)).join(" and ")}, start your match.`,
        "tournament battle",
        "Play match",
      ),
    ];
  const count = t.players.length;
  return [
    ...(count < 8
      ? [
          step(
            `Anyone can join (${count}/8 so far).`,
            "tournament join",
            "Join",
            { again: true },
          ),
        ]
      : []),
    ...([2, 4, 8].includes(count)
      ? [
          step(
            `${mention(c, t.host)}, start the bracket when everyone is in.`,
            "tournament start",
            "Start bracket",
          ),
        ]
      : []),
  ];
}

async function raidSteps(tx, { p, c, now }) {
  if (!c.isGroup || !p.rpg.champion) return [];
  const raid = await tx.get(`raid:${c.chat}`);
  const lead = healthy(p)[0];
  if (raid && !raid.done && raid.expires > now && lead) {
    const best = strongest(attacks(lead, raid.boss, raid.weather));
    const slot = best?.slot ?? 1;
    const order = [slot, ...[1, 2, 3, 4].filter((n) => n !== slot)].filter(
      (n) => lead.moves[n - 1]?.pp > 0,
    );
    return (order.length ? order : [1]).map((n, i) => {
      const name = lead.moves[n - 1]
        ? moveName(lead.moves[n - 1].id)
        : "Struggle";
      return step(
        i
          ? ""
          : `Attack with *${label(lead)}*. Its best move is *${name}*. Wait 8 seconds between attacks.`,
        `raid fight ${n} ${raid.id} ${raid.turn}`,
        `${n}. ${name}`,
        { hidden: i > 0, typed: `raid fight ${n}` },
      );
    });
  }
  if (await tx.get(`raid-reward:${profileKey(c.actor)}`))
    return [
      step(
        "Your raid reward is waiting.",
        "raid claim",
        "Claim raid rewards",
        OWN,
      ),
    ];
  return raid && now - raid.started < 3_600_000
    ? [
        step(
          `The next raid can start in ${duration(3_600_000 - (now - raid.started))}.`,
          "raid start",
          "Start a raid",
          OWN,
        ),
      ]
    : [
        step(
          "Start a raid for this group. It costs 500 NC.",
          "raid start",
          "Start a raid",
          OWN,
        ),
      ];
}

function daycareSteps(s) {
  const { p, place, now } = s,
    care = p.rpg.daycare;
  if (!place.daycare) {
    const path = route(p, (id) => WORLD[id].daycare);
    return path
      ? [hop(path, `The day care is in *${nameOf(path.at(-1))}*.`)]
      : [];
  }
  if (!care) {
    if (p.party.length >= 3 && p.coins >= 500)
      for (let i = 0; i < p.party.length; i++)
        for (let j = i + 1; j < p.party.length; j++)
          if (compatible(p.party[i], p.party[j]))
            return [
              step(
                `Leave *${label(p.party[i])}* and *${label(p.party[j])}* here for 500 NC.`,
                `daycare deposit ${i + 1} ${j + 1}`,
                "Deposit both parents",
                OWN,
              ),
            ];
    return [
      find(
        s,
        "You need three party Pokémon, two of them a matching pair. Catch more.",
      ),
    ];
  }
  const walked = p.rpg.steps - care.steps,
    left = 1_800_000 - (now - (care.bred ?? care.at));
  const home = step(
    "Or take both parents home.",
    "daycare withdraw",
    "Withdraw parents",
    OWN,
  );
  if (walked >= 1000 && left <= 0)
    return [
      p.eggs.length >= 6
        ? step("Your egg box is full. Hatch one first.", "egg list", "Egg box")
        : step("Breed an egg for 1,000 NC.", "breed", "Breed egg", OWN),
      home,
    ];
  return [
    walked < 1000
      ? hop(
          [p.rpg.location, place.exits.find((id) => reachable(p, id))],
          `Travel ${Math.ceil((1000 - walked) / 100)} more times before the next egg.`,
        )
      : step(
          `The next egg is ready to breed in ${duration(left)}.`,
          "breed",
          "Breed egg",
          { ...OWN, again: true },
        ),
    home,
  ];
}

// Steps that follow directly from the command that was just used.
async function follow(tx, s) {
  const { p, c, now } = s,
    [a, b] = c.args;
  const caught = c.notes?.caught;
  if (caught) {
    const where = p.party.some((mon) => mon.id === caught) ? "party" : "pc";
    const slot = p[where].findIndex((mon) => mon.id === caught) + 1;
    return slot ? [view(p, slot, where)] : [];
  }
  switch (c.command) {
    case "party":
    case "pokemonstats":
    case "iv": {
      const slot = b === "pc" ? null : partySlot(p, a);
      if (slot) return [...evolve(s, [slot - 1]), ...learn(s, [slot - 1], 100)];
      if (a) return [];
      const best = strongestIndex(p.party),
        lead = p.party[0];
      if (
        best > 0 &&
        p.party[best].hp > 0 &&
        (lead.hp <= 0 || p.party[best].level >= lead.level + 5)
      )
        return [
          step(
            `Put *${label(p.party[best])}* first. It's your strongest.`,
            `pokemonswap 1 ${best + 1}`,
            `Lead with ${label(p.party[best])}`,
            OWN,
          ),
        ];
      return [view(p, 1)];
    }
    case "pc": {
      if (!p.pc.length) return [];
      const slot = strongestIndex(p.pc) + 1;
      return p.party.length < 6
        ? [
            step(
              `Your party has room. Add *${label(p.pc[slot - 1])}*.`,
              `t2party ${slot}`,
              `Add ${label(p.pc[slot - 1])}`,
              OWN,
            ),
          ]
        : [view(p, slot, "pc")];
    }
    case "bag":
      return [
        ...Object.keys(p.bag)
          .filter((id) => SHOP[id]?.stone || id === "rarecandy")
          .flatMap((id) => useItem(s, id))
          .slice(0, 1),
        ...(dailyReady(s) ? [daily()] : []),
        step("Buy balls, medicine and stones.", "pokemart", "Shop prices"),
      ];
    case "pokemart":
      return ballCount(p) < 5 && p.coins >= SHOP.pokeball.price
        ? [buyBalls("You're low on Poké Balls.")]
        : [];
    case "pbuy":
      if (!c.failed) return useItem(s, a);
      return SHOP[a]?.price > p.coins
        ? dailyReady(s)
          ? [daily()]
          : [find(s, "Beat wild Pokémon to earn 100 NC each.")]
        : [step("See what the shop sells.", "pokemart", "Shop prices")];
    case "pdaily":
      return ballCount(p) < 5 && p.coins >= SHOP.pokeball.price
        ? [buyBalls("You're low on Poké Balls.")]
        : [];
    case "heal":
    case "previve":
    case "useitem":
      return [
        ...healing(s, true),
        ...(!c.failed && partySlot(p, b) ? [view(p, partySlot(p, b))] : []),
      ];
    case "egg":
      return eggSteps(s);
    case "breed":
    case "daycare":
      return daycareSteps(s);
    case "pokedex": {
      const found = Object.values(data.pokemon).find(
        (entry) => String(entry.id) === a || entry.name === keyOf(a ?? ""),
      );
      return found ? whereToFind(s, found.id) : [];
    }
    case "learn":
    case "teach":
    case "evolve":
    case "nickname":
    case "helditem":
    case "evtrain": {
      const slot = partySlot(p, a);
      if (!slot)
        return [step("Check your party slots first.", "party", "Party")];
      if (c.command === "learn" && (!b || c.failed))
        return learn(s, [slot - 1], 100);
      return c.failed ? [] : [view(p, slot)];
    }
    case "pokemonswap":
    case "t2pc":
    case "t2party":
    case "gpm":
      return [...roster(s), step("Check your party.", "party", "Party")];
    case "prelease":
      return [step("Check your PC slots.", "pc", "Open PC")];
    case "gym":
    case "gymchallenge":
      return gymSteps(tx, s);
    case "battle":
    case "ranked":
      return c.isGroup && healthy(p).length && !s.crowded
        ? [
            step(
              "Challenge a friend: tag them, or reply to their message.",
              c.command === "ranked"
                ? "ranked @friend"
                : "battle challenge @friend",
              "",
              { plain: true },
            ),
            ...(c.command === "ranked"
              ? [step("See the leaderboard.", "ranked top", "Ranked standings")]
              : []),
          ]
        : [];
    case "trade": {
      const offer = await tx.get(`trade:${profileKey(c.actor)}`);
      if (offer && offer.expires > now)
        return [
          step(
            `${mention(c, offer.to)}, take the trade within ${duration(offer.expires - now)}.`,
            `trade accept ${offer.id}`,
            "Accept trade",
            { typed: "trade accept" },
          ),
          step("Or say no.", `trade decline ${offer.id}`, "Decline trade", {
            typed: "trade decline",
          }),
          step(
            `${mention(c, offer.from)} can still take the offer back.`,
            "trade cancel",
            "Cancel your offer",
          ),
        ];
      return c.isGroup && a !== "accept"
        ? [
            step(
              "Offer a trade: your party slot, their party slot, then tag them.",
              "trade offer 1 1 @friend",
              "",
              { plain: true },
            ),
          ]
        : [step("Check your party.", "party", "Party")];
    }
    case "tournament":
      return tournamentSteps(tx, s);
    case "raid":
      return raidSteps(tx, s);
    case "pachievements":
      return achievements(p).some((goal) => goal.done && !goal.claimed)
        ? [
            step(
              "Collect your finished achievements.",
              "pachievements claim",
              "Claim rewards",
              OWN,
            ),
          ]
        : [];
    default:
      return [];
  }
}

// Replies people read slowly get two steps, results get three.
const LOOKUPS = new Set([
  "party",
  "pc",
  "pokemonstats",
  "iv",
  "pokedex",
  "bag",
  "pokemart",
  "pmap",
  "gym",
  "quests",
  "pgym",
  "league",
  "pachievements",
]);
const FIGHTS =
  /^(explore|spawnpokemon|gymchallenge|trainer|pgym|league|raid|battle|ranked @|tournament)\b/;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export async function nextSteps(tx, p, c, now) {
  const running = await tx.get(`b:${c.chat}`);
  const battle = running?.expires > now ? running : null;
  if (p.busy) {
    if (p.busy.chat !== c.chat)
      return [
        step(
          "You have an encounter or battle open in another chat. Finish or leave it there first.",
          "",
          "",
          { plain: true },
        ),
      ];
    // An open menu already asks for one choice.
    if (battle?.id === p.busy.id)
      return battleMenu(c) && !c.failed ? [] : battleSteps(p, battle, c, now);
  }
  if (c.command === "pokemart" && c.args[0] === "item" && !c.failed)
    return [
      step(
        `Buy one pack for ${nc(SHOP[c.args[1]].price)}.`,
        `pbuy ${c.args[1]}`,
        `Buy for ${SHOP[c.args[1]].price} NC`,
        OWN,
      ),
      step("Or keep looking.", "pokemart", "Back to PokéMart"),
    ];
  const s = {
    p,
    c,
    now,
    place: WORLD[p.rpg.location],
    crowded: Boolean(battle),
    hatched: c.notes?.hatched,
  };
  const asked = [c.command, ...c.args].join(" ");
  // With the whole party fainted, healing comes first and no fight makes sense.
  const down = !healthy(p).length;
  const steps = [
    ...(down ? healing(s) : []),
    ...(await follow(tx, s)).filter(
      (item) => !down || !FIGHTS.test(item.command),
    ),
    ...general(s),
  ].filter(
    (item, i, all) =>
      (item.again || c.failed || !same(item.command, asked)) &&
      all.findIndex((other) => other.command === item.command) === i,
  );
  if (c.command === "raid" && steps.some((item) => item.hidden))
    return steps.filter((item) => item.command.startsWith("raid fight"));
  const limit = c.failed || LOOKUPS.has(c.command) ? 2 : 3;
  // The world screens always keep a way to the map.
  if (["adventure", "travel"].includes(c.command) && !c.failed)
    return [
      ...steps.slice(0, 2),
      step("See the whole map.", "pmap", "World map"),
    ];
  return steps.slice(0, limit);
}

/* ---------- Text ---------- */

const NUMBERS = ["1️⃣", "2️⃣", "3️⃣"];
export function nextBlock(steps, prefix) {
  const shown = steps.filter((item) => !item.hidden && item.say);
  if (!shown.length) return "";
  return [
    "━━━━━━━━━━━━━━\n👉 *WHAT NEXT*",
    ...shown.map(
      (item, i) =>
        `${shown.length > 1 ? `${NUMBERS[i] ?? "•"} ` : ""}${item.say}${item.command ? `\n      ${code(prefix, item.typed ?? item.command)}` : ""}`,
    ),
  ].join("\n\n");
}
export const stepButtons = (steps) =>
  steps
    .filter((item) => !item.plain)
    .map(({ button, command, say, typed, hidden, plain, again, ...rest }) => ({
      text: button,
      command,
      ...(again ? { again } : {}),
      ...rest,
    }));

// The five-line lesson shown before and right after choosing a starter.
export const howToPlay = (prefix) => [
  "📘 *How to play*",
  `1️⃣ *Find* a wild Pokémon · ${code(prefix, "spawnpokemon")}`,
  `2️⃣ *Weaken* it with a move · ${code(prefix, "catch fight 1")}`,
  `3️⃣ *Catch* it with a ball · ${code(prefix, "throw pokeball")}`,
  `4️⃣ *Heal* for free in a town · ${code(prefix, "heal center")}`,
  `5️⃣ *Travel*, beat gyms and win badges · ${code(prefix, "adventure")}`,
];
export const howToStart = (prefix) => [
  "🌱 *How to start*",
  `Pick your first Pokémon, for example ${code(prefix, `startjourney ${data.pokemon[STARTERS[0]].name}`)}.`,
  "You also get 2,500 NC, 10 Poké Balls and 3 Potions for free.",
];
