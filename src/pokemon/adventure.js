import { randomUUID, createHash } from "node:crypto";
import {
  data,
  createPokemon,
  integer,
  label,
  stats,
  moveName,
  moveSlot,
  gainExperience,
  title,
} from "./catalog.js";
import { round, ai, clean, VOLATILE } from "./battle.js";
import { bar, panel, row, tips } from "../economy/format.js";
import { hpBar } from "./format.js";
import { showBattle, showOne, showPair } from "./scenes.js";
import {
  beaten,
  WORLD,
  TRAINERS,
  CAMPAIGN_GYMS,
  LEAGUE,
  QUESTS,
  HELD,
  MACHINES,
} from "./world.js";
import {
  fail,
  profileKey,
  choose,
  count,
  idle,
  mention,
  ready,
  add,
  progress,
  pay,
  credit,
} from "./player.js";

export const ADVENTURE_COMMANDS = new Set([
  "adventure",
  "pmap",
  "travel",
  "explore",
  "talk",
  "quests",
  "trainer",
  "pgym",
  "league",
  "helditem",
  "teach",
  "daycare",
  "breed",
  "trade",
  "tournament",
  "raid",
  "pachievements",
  "evtrain",
]);
const fingerprint = (mon) =>
  createHash("sha256").update(JSON.stringify(mon)).digest("hex");
// True once the trainer owns the quest HM that opens this kind of lock.
export const hasField = (p, name) =>
  Object.entries(MACHINES).some(([id, m]) => m.field === name && p.bag[id] > 0);
const record = (p, name) => p.rpg.completed.includes(name);
export const reachable = (p, id) => {
  const place = WORLD[id];
  return (
    place &&
    (!place.badges || p.rpg.badges.length >= place.badges) &&
    (!place.champion || p.rpg.champion) &&
    (!place.field || hasField(p, place.field))
  );
};
export function migrate(p) {
  if (!p || ![1, 2].includes(p.version)) {
    if (p) throw new Error("Unsupported Pokémon save version");
    return;
  }
  if (!p.rpg)
    p.rpg = {
      location: "pallet",
      visited: ["pallet"],
      defeated: [],
      badges: [],
      completed: [],
      league: 0,
      champion: false,
      daycare: null,
      steps: 0,
      achievements: [],
      raidWins: 0,
    };
  if (!WORLD[p.rpg.location]) throw new Error("Invalid saved location");
  p.rpg.tournamentWins ??= 0;
  for (const mon of [...p.party, ...p.pc, ...(p.rpg.daycare?.parents ?? [])]) {
    mon.ability ??= data.pokemon[mon.species]?.abilities?.[0] ?? null;
  }
  p.version = 2;
}
export function locationEncounter(p, rng) {
  const place = WORLD[p.rpg.location];
  if (!place.wild)
    fail(
      "No wild grass here. Use pmap, then travel to a route, forest or cave.",
    );
  return {
    species: place.wild[integer(place.wild.length, rng)],
    level:
      place.levels[0] + integer(place.levels[1] - place.levels[0] + 1, rng),
  };
}
function locationText(p, prefix) {
  const place = WORLD[p.rpg.location];
  const quests = Object.entries(QUESTS).filter(
    ([id, q]) => q.location === p.rpg.location && !record(p, id),
  );
  const rival = (id) =>
    `${TRAINERS[id].name.split(" · ")[0]} (Lv.${Math.max(...TRAINERS[id].team.map(([, level]) => level))})`;
  return panel(
    [
      `📍 *${place.name}*`,
      `_${place.region.charAt(0).toUpperCase() + place.region.slice(1)} · 🏅 ${p.rpg.badges.length}/8 badges · 👑 League ${p.rpg.league}/5${p.rpg.champion ? " · Champion" : ""}_`,
    ],
    [
      "🧭 *Exits*",
      place.exits
        .map((id) => `${reachable(p, id) ? "➡️" : "🔒"} ${id}`)
        .join(" · "),
    ],
    [
      place.wild
        ? `🌿 *Wild Pokémon:* Lv.${place.levels.join("–")} · \`${prefix}explore\``
        : `🏥 *Pokémon Center:* free healing · \`${prefix}heal center\``,
      place.gym &&
        `🏟️ *Gym:* ${rival(place.gym)} · ${beaten(p, place.gym) ? "✅ beaten" : `\`${prefix}pgym challenge\``}`,
      place.trainer &&
        `🧑 *Trainer:* ${rival(place.trainer)} · ${beaten(p, place.trainer) ? "✅ beaten" : `\`${prefix}trainer ${place.trainer}\``}`,
      place.daycare &&
        `🥚 *Day care:* \`${prefix}daycare\` · \`${prefix}breed\``,
      ...quests.map(([id, q]) =>
        q.test(p)
          ? `🎁 *Quest reward ready:* \`${prefix}quests claim ${id}\``
          : `📜 *Quest:* ${q.text} · \`${prefix}talk\``,
      ),
    ],
  );
}

export async function adventure(game, tx, p, c) {
  const [sub, a, b, d] = c.args,
    prefix = c.prefix ?? "-",
    now = game.now();
  const place = WORLD[p.rpg.location];
  switch (c.command) {
    case "adventure":
      return panel(
        [
          "🎮 *POKÉMON ADVENTURE*",
          "_8 Kanto gyms → Victory Road → Elite Four & Champion → Hoenn and the Frontier_",
        ],
        locationText(p, prefix),
        [
          "🛠️ *Trainer tools*",
          ["helditem", "teach", "daycare", "trade", "tournament", "raid"]
            .map((name) => `\`${prefix}${name}\``)
            .join(" · "),
        ],
        "_Quests give HMs that open 🔒 locked routes. NC is only for Pokémon, separate from your NCR wallet._",
      );
    case "pmap": {
      const region = sub ?? place.region;
      if (!["kanto", "hoenn"].includes(region))
        fail("Choose pmap kanto or pmap hoenn.");
      return `🗺️ *${region.toUpperCase()} MAP*\n_📍 you · ➡️ open · 🔒 locked_\n\n${Object.entries(
        WORLD,
      )
        .filter(([, l]) => l.region === region)
        .map(
          ([id, l]) =>
            `${id === p.rpg.location ? "📍" : reachable(p, id) ? "➡️" : "🔒"} *${id}* → ${l.exits.join(", ")}`,
        )
        .join(
          "\n",
        )}\n\n_Travel along connected exits. Locks open with badges, a quest HM, or the Champion title._`;
    }
    case "travel": {
      idle(p);
      if (!place.exits.includes(sub))
        fail(
          `You can't get there directly. Choose an adjacent exit: ${place.exits.join(", ")}.`,
        );
      if (!reachable(p, sub)) {
        const to = WORLD[sub];
        const needs = [
          to.badges && `${to.badges} badge${to.badges > 1 ? "s" : ""}`,
          to.field && `the ${to.field} HM`,
          to.champion && "the Champion title",
        ].filter(Boolean);
        fail(`🔒 Locked: *${to.name}* needs ${needs.join(" and ")}.`);
      }
      if (p.rpg.movedAt !== undefined && now - p.rpg.movedAt < 8000)
        fail("Wait 8 seconds between journeys; movement also progresses eggs.");
      p.rpg.location = sub;
      p.rpg.movedAt = now;
      p.rpg.steps += 100;
      if (!p.rpg.visited.includes(sub)) p.rpg.visited.push(sub);
      progress(p, 100);
      for (const mon of p.rpg.daycare?.parents ?? []) gainExperience(mon, 100);
      for (const mon of p.party)
        mon.friendship = Math.min(255, mon.friendship + 1);
      return locationText(p, prefix);
    }
    case "explore": {
      idle(p);
      ready(p);
      if (p.spawned && now - p.spawned < 60000)
        fail("Explore once per minute, shared with spawnpokemon.");
      const wild = locationEncounter(p, game.rng);
      const battle = await game.begin(tx, p, c, {
        mode: "wild",
        enemy: [createPokemon(wild.species, wild.level, game.rng)],
      });
      p.spawned = now;
      p.dexSeen ??= [];
      if (!p.dexSeen.includes(wild.species)) p.dexSeen.push(wild.species);
      return panel(
        [
          `🌿 *A WILD ${data.pokemon[wild.species].name.toUpperCase()} APPEARED!*`,
          `_${place.name}_`,
        ],
        game.status(battle, c, { line: game.entrance(battle) }),
      );
    }
    case "talk": {
      const quests = Object.entries(QUESTS).filter(
        ([, q]) => q.location === p.rpg.location && (!sub || q.npc === sub),
      );
      if (quests.length)
        return quests
          .map(([id, q]) =>
            panel(`💬 *${q.npc.toUpperCase()} · ${q.name}*`, `_${q.text}_`, [
              record(p, id)
                ? "✅ Completed"
                : q.test(p)
                  ? "🎁 *Ready to claim*"
                  : "⬜ In progress",
              `💰 ${q.reward.toLocaleString("en-US")} NC · 🎁 ${Object.keys(q.items).join(", ")}`,
            ]),
          )
          .join("\n\n");
      if (place.npc === "league")
        return "💬 *LEAGUE OFFICIAL*\n\n_Bring eight badges and beat your rival on Victory Road. Then the League is yours to challenge._";
      if (place.npc === "birch")
        return "💬 *BIRCH*\n\n_Find Team Aqua in Petalburg Woods, then visit Devon in Rustboro._";
      fail(
        "No quest NPC with that name here. Use talk without a name or check pmap.",
      );
    }
    case "quests": {
      if (sub === "claim") {
        const q = QUESTS[a];
        if (!q) fail("Choose a quest shown by quests.");
        if (record(p, a)) fail("That quest reward was already claimed.");
        if (q.location !== p.rpg.location || !q.test(p))
          fail(`Return to ${q.location} after completing: ${q.text}`);
        credit(p, q.reward);
        p.rpg.completed.push(a);
        for (const [id, n] of Object.entries(q.items))
          p.bag[id] = (p.bag[id] ?? 0) + n;
        return panel(`📜 *QUEST COMPLETE · ${q.name.toUpperCase()}*`, [
          row("💰", "Reward", `+${q.reward.toLocaleString("en-US")} NC`),
          Object.keys(q.items).length &&
            row("🎁", "Items", Object.keys(q.items).join(", ")),
        ]);
      }
      {
        const done = Object.keys(QUESTS).filter((id) => record(p, id)).length;
        return panel(
          [
            "📜 *QUEST JOURNAL*",
            `_${done}/${Object.keys(QUESTS).length} complete_`,
          ],
          Object.entries(QUESTS).map(
            ([id, q]) =>
              `${record(p, id) ? "✅" : q.test(p) ? "🎁" : "⬜"} *${id}* · ${q.reward.toLocaleString("en-US")} NC${q.test(p) && !record(p, id) ? " · ready to claim" : ""}\n      _${q.text}_\n      📍 ${q.npc} at ${q.location}`,
          ),
          tips(prefix, "quests claim <id>", "talk <npc>"),
        );
      }
    }
    case "pgym":
    case "league":
    case "trainer": {
      let id = sub;
      if (c.command === "pgym") {
        if (sub !== "challenge")
          return panel(
            [
              "🏅 *KANTO BADGES*",
              `_${p.rpg.badges.length}/8 · ${bar(p.rpg.badges.length, 8, 8, false)}_`,
            ],
            CAMPAIGN_GYMS.map(
              (id, i) =>
                `${p.rpg.badges.includes(id) ? "✅" : `${i + 1}.`} *${TRAINERS[id].name}* · ${TRAINERS[id].location}`,
            ),
          );
        id = place.gym;
        if (!id) fail("Travel to a gym city first.");
      }
      if (c.command === "league") {
        if (sub !== "challenge")
          return panel(
            ["🏆 *INDIGO LEAGUE*", `_${p.rpg.league}/${LEAGUE.length} beaten_`],
            LEAGUE.map(
              (id, i) =>
                `${i < p.rpg.league ? "✅" : `${i + 1}.`} *${TRAINERS[id].name}*`,
            ),
            "_Your HP and PP carry over between matches, but you can heal in between. Losing once restarts the League run._",
          );
        id = LEAGUE[p.rpg.league];
        if (!id)
          fail(
            "You are Champion. Travel from vermilion to littleroot for the Hoenn expedition.",
          );
      }
      const trainer = TRAINERS[id];
      if (!trainer || trainer.location !== p.rpg.location)
        fail(
          "That trainer is not here. Use pmap or trainer <local-trainer-id>.",
        );
      const gymIndex = CAMPAIGN_GYMS.indexOf(id);
      if (gymIndex >= 0 && CAMPAIGN_GYMS[p.rpg.badges.length] !== id)
        fail("Challenge the next unclaimed campaign gym in order. Use pgym.");
      const leagueIndex = LEAGUE.indexOf(id);
      if (
        leagueIndex >= 0 &&
        (p.rpg.badges.length !== 8 ||
          !p.rpg.defeated.includes("rival-final") ||
          p.rpg.league !== leagueIndex)
      )
        fail(
          "Earn eight badges, defeat rival-final, and challenge the League in order.",
        );
      if (
        trainer.prerequisite &&
        !p.rpg.defeated.includes(trainer.prerequisite)
      )
        fail(`Defeat ${trainer.prerequisite} first.`);
      if (trainer.field && !hasField(p, trainer.field))
        fail(`Complete the ${trainer.field} HM quest first.`);
      if (p.rpg.defeated.includes(id) && leagueIndex < 0)
        fail(
          "You already defeated this story trainer. Wild encounters and group gyms remain available for training.",
        );
      const battle = await game.begin(tx, p, c, {
        mode: "story",
        enemy: trainer.team.map(([s, l]) => createPokemon(s, l, game.rng)),
        story: id,
      });
      return panel(
        `⚔️ *${trainer.name.toUpperCase()} WANTS TO BATTLE!*`,
        game.status(battle, c, { line: game.entrance(battle, trainer.name) }),
      );
    }
    case "helditem": {
      idle(p);
      const mon = choose(p.party, sub);
      if (!a)
        return panel(
          `🎒 *${label(mon)}* holds *${title(mon.held ?? "nothing")}*.`,
          tips(prefix, `helditem ${sub} <item>`, `helditem ${sub} remove`),
        );
      if (a !== "remove" && (!Object.hasOwn(HELD, a) || !p.bag[a]))
        fail("Choose an owned held item from pokemart.");
      if (mon.held) {
        if ((p.bag[mon.held] ?? 0) >= 9999)
          fail("Bag full for the currently held item.");
        p.bag[mon.held] = (p.bag[mon.held] ?? 0) + 1;
      }
      mon.held = a === "remove" ? null : a;
      if (mon.held) p.bag[a]--;
      return `${label(mon)} now holds ${title(mon.held ?? "nothing")}.`;
    }
    case "teach": {
      idle(p);
      const mon = choose(p.party, sub),
        machine = MACHINES[a];
      if (!machine || !p.bag[a] || !data.moves[machine.move])
        fail("Choose an owned supported TM/HM from your bag.");
      if (!data.pokemon[mon.species].tms.includes(machine.move))
        fail("That species cannot learn this machine move.");
      if (mon.moves.some((m) => m.id === machine.move))
        fail("This Pokémon already knows that move.");
      if (mon.moves.length === 4)
        mon.moves[count(b, 4) - 1] = moveSlot(machine.move);
      else mon.moves.push(moveSlot(machine.move));
      if (!machine.field) p.bag[a]--;
      return `${label(mon)} learned ${moveName(machine.move)}. ${machine.field ? "Reusable HM retained." : "TM consumed."}`;
    }
    case "daycare": {
      idle(p);
      if (!place.daycare) fail("Visit the daycare on route-5 or in slateport.");
      if (sub === "deposit") {
        if (p.rpg.daycare) fail("Withdraw your current daycare parents first.");
        const one = choose(p.party, a),
          two = choose(p.party, b);
        if (one.id === two.id || p.party.length < 3)
          fail("Deposit two distinct parents and keep one party Pokémon.");
        if (!compatible(one, two))
          fail(
            "Parents need compatible egg groups and genders, or one Ditto. Undiscovered/legendary species cannot breed.",
          );
        pay(p, 500);
        p.rpg.daycare = {
          parents: [one, two],
          at: now,
          bred: null,
          steps: p.rpg.steps,
        };
        p.party = p.party.filter((m) => ![one.id, two.id].includes(m.id));
        return panel(
          "🏡 *BOTH PARENTS ARE AT THE DAY CARE*",
          "_An egg needs 30 minutes and 1,000 travel steps. Your Pokémon keep their items and stay yours._",
        );
      }
      const care = p.rpg.daycare;
      if (sub === "withdraw") {
        if (!care) fail("No parents in daycare.");
        if (p.party.length + p.pc.length + 2 > 206)
          fail("Make room in party or PC for both parents.");
        care.parents.forEach((mon) => add(p, mon));
        p.rpg.daycare = null;
        return "🏡 *Both parents are back with you.*";
      }
      if (care) showPair(c, "DAY CARE", "AND", ...care.parents);
      return care
        ? panel("🏡 *DAY CARE*", [
            row("💞", "Parents", care.parents.map(label).join(" + ")),
            row(
              "👣",
              "Steps",
              `${Math.min(1000, p.rpg.steps - care.steps)}/1,000`,
            ),
            row(
              "⏳",
              "Time left",
              `${Math.max(0, Math.ceil((1800000 - (now - (care.bred ?? care.at))) / 60000))} min`,
            ),
          ])
        : panel(
            "🏡 *DAY CARE*",
            "_It's empty. Leave two matching Pokémon here for 500 NC and they'll give you an egg._",
          );
    }
    case "breed": {
      idle(p);
      if (!place.daycare || !p.rpg.daycare)
        fail("Visit your deposited parents at a daycare.");
      const care = p.rpg.daycare;
      if (
        now - (care.bred ?? care.at) < 1800000 ||
        p.rpg.steps - care.steps < 1000
      )
        fail(
          "Breeding needs 30 minutes and 1,000 travel steps since deposit or the previous egg.",
        );
      if (p.eggs.length >= 6) fail("Your egg box is full.");
      pay(p, 1000);
      const mother =
        care.parents.find((m) => m.gender === "female" && m.species !== 132) ??
        care.parents.find((m) => m.species !== 132);
      let s = data.pokemon[mother.species];
      while (s.parent && data.pokemon[s.parent]) s = data.pokemon[s.parent];
      const child = createPokemon(s.id, 5, game.rng),
        indices = [0, 1, 2, 3, 4, 5];
      if (mother.held === "everstone" && game.rng() < 0.5)
        child.nature = mother.nature;
      for (let i = 0; i < 3; i++) {
        const index = indices.splice(integer(indices.length, game.rng), 1)[0];
        child.ivs[index] = care.parents[integer(2, game.rng)].ivs[index];
      }
      child.hp = stats(child)[0];
      p.eggs.push({
        id: randomUUID(),
        type: "normal",
        species: s.id,
        shiny: child.shiny,
        steps: 0,
        child,
      });
      care.bred = now;
      care.steps = p.rpg.steps;
      return panel(
        "🥚 *YOU GOT AN EGG!*",
        "_It inherited three stats from its parents. Walk it until it hatches._",
      );
    }
    case "trade":
      return trade(game, tx, p, c);
    case "tournament":
      return tournament(game, tx, p, c);
    case "raid":
      return raid(game, tx, p, c);
    case "evtrain": {
      idle(p);
      const mon = choose(p.party, sub),
        index = [
          "hp",
          "attack",
          "defense",
          "spattack",
          "spdefense",
          "speed",
        ].indexOf(a);
      if (index < 0)
        fail("Choose hp, attack, defense, spattack, spdefense or speed.");
      if (mon.hp <= 0) fail("Heal this Pokémon before training.");
      if (mon.trainedAt !== undefined && now - mon.trainedAt < 3600000)
        fail(
          "EV training is once per hour per Pokémon, including gifts and trades.",
        );
      const earned = Math.min(
        8,
        252 - mon.evs[index],
        510 - mon.evs.reduce((x, y) => x + y, 0),
      );
      if (earned <= 0) fail("This Pokémon has reached its EV limit.");
      pay(p, 800);
      const hp = stats(mon)[0];
      mon.evs[index] += earned;
      mon.hp += stats(mon)[0] - hp;
      mon.trainedAt = now;
      return `${label(mon)} earned ${earned} ${a} EVs for 800 NC. Per-stat cap 252; total cap 510.`;
    }
    case "pachievements": {
      let reward = 0;
      if (sub === "claim")
        for (const goal of achievements(p))
          if (goal.done && !goal.claimed) {
            p.rpg.achievements.push(goal.id);
            reward += goal.reward;
          }
      credit(p, reward);
      const goals = achievements(p);
      return panel(
        [
          "🏅 *ADVENTURE ACHIEVEMENTS*",
          `_${p.rpg.achievements.length}/${goals.length} claimed_`,
        ],
        reward && `🎉 *Claimed ${reward.toLocaleString("en-US")} NC!*`,
        goals.map(
          (g) =>
            `${g.claimed ? "✅" : g.done ? "🎁" : "⬜"} *${g.id}* · ${g.reward.toLocaleString("en-US")} NC${g.done && !g.claimed ? " · ready to claim" : ""}`,
        ),
        "_Collector: 25 species · Explorer: 20 locations · Champion · a Frontier win · a raid win_",
      );
    }
  }
}
// One-time milestones shown and claimed with pachievements.
export const achievements = (p) =>
  [
    { id: "collector", done: p.dex.length >= 25, reward: 2500 },
    { id: "explorer", done: p.rpg.visited.length >= 20, reward: 2500 },
    { id: "champion", done: p.rpg.champion, reward: 5000 },
    {
      id: "frontier",
      done: p.rpg.defeated.includes("frontier-brain"),
      reward: 5000,
    },
    { id: "raider", done: p.rpg.raidWins >= 1, reward: 2000 },
  ].map((goal) => ({
    ...goal,
    claimed: p.rpg.achievements.includes(goal.id),
  }));
export function compatible(one, two) {
  const a = data.pokemon[one.species],
    b = data.pokemon[two.species];
  if (
    a.legendary ||
    b.legendary ||
    a.eggGroups.includes(15) ||
    b.eggGroups.includes(15)
  )
    return false;
  if (one.species === 132 || two.species === 132)
    return one.species !== two.species;
  return (
    one.gender !== two.gender &&
    ![one.gender, two.gender].includes("genderless") &&
    a.eggGroups.some((g) => b.eggGroups.includes(g))
  );
}
// Trade offers this trainer can still answer in this chat.
async function offersTo(tx, actor, chat, now) {
  const keys = (await tx.get(`offers:${chat}`)) ?? [];
  const offers = await Promise.all(keys.map((key) => tx.get(`trade:${key}`)));
  return offers.filter(
    (offer) =>
      offer?.to === actor && offer.chat === chat && offer.expires > now,
  );
}
async function trade(game, tx, p, c) {
  if (!c.isGroup)
    fail("Create and accept trades in a group shared by both trainers.");
  idle(p);
  const [sub, a, b] = c.args,
    key = `trade:${profileKey(c.actor)}`,
    now = game.now();
  if (sub === "offer") {
    const target = await game.target(c),
      other = await game.load(tx, target);
    idle(other);
    const one = choose(p.party, a),
      two = choose(other.party, b),
      existing = await tx.get(key);
    if (existing && existing.expires > now)
      fail("Cancel your current offer first.");
    const offer = {
      id: randomUUID(),
      from: c.actor,
      to: target,
      one: one.id,
      two: two.id,
      oneState: fingerprint(one),
      twoState: fingerprint(two),
      chat: c.chat,
      expires: now + 300000,
    };
    tx.set(key, offer);
    tx.set(`offer:${offer.id}`, profileKey(c.actor));
    // Everyone with an offer open in this chat, so accepting needs no ID.
    const open = [];
    for (const from of (await tx.get(`offers:${c.chat}`)) ?? []) {
      const other = await tx.get(`trade:${from}`);
      if (
        from !== profileKey(c.actor) &&
        other?.chat === c.chat &&
        other.expires > now
      )
        open.push(from);
    }
    tx.set(`offers:${c.chat}`, [...open, profileKey(c.actor)]);
    if (existing) tx.set(`offer:${existing.id}`, null);
    showPair(c, "TRADE OFFER", "FOR", one, two);
    return panel(
      "🤝 *TRADE OFFER*",
      [
        `🔵 ${mention(c, c.actor)} gives *${label(one)}* · Lv.${one.level}`,
        `🔴 ${mention(c, target)} gives *${label(two)}* · Lv.${two.level}`,
      ],
      "_Open for five minutes. If either Pokémon changes, make a new offer._",
    );
  }
  if (sub === "cancel") {
    const offer = await tx.get(key);
    if (offer) tx.set(`offer:${offer.id}`, null);
    tx.set(key, null);
    return "🚫 *Your trade offer was cancelled.*";
  }
  if (sub === "accept" || sub === "decline") {
    let wanted = a;
    if (!/^[a-f0-9-]{36}$/.test(a ?? "")) {
      let offers = await offersTo(tx, c.actor, c.chat, now);
      if (offers.length > 1) {
        const from = await game.target(c).catch(() => undefined);
        const theirs = offers.filter((offer) => offer.from === from);
        if (theirs.length) offers = theirs;
      }
      if (!offers.length)
        fail("Nobody has an open trade offer for you in this chat.");
      if (offers.length > 1)
        fail(
          `You have ${offers.length} trade offers here. Tag the trainer whose offer you mean, or use the buttons under it.`,
        );
      wanted = offers[0].id;
    }
    const senderKey = await tx.get(`offer:${wanted}`);
    const offer = senderKey && (await tx.get(`trade:${senderKey}`));
    if (
      !offer ||
      offer.id !== wanted ||
      offer.to !== c.actor ||
      offer.chat !== c.chat ||
      offer.expires <= now
    )
      fail(
        "This trade offer expired, changed, or belongs to another trainer/chat.",
      );
    if (sub === "decline") {
      tx.set(`trade:${senderKey}`, null);
      tx.set(`offer:${wanted}`, null);
      return "🚫 *Trade declined.* Everyone keeps their Pokémon.";
    }
    const sender = await game.load(tx, offer.from);
    idle(sender);
    const i = sender.party.findIndex((m) => m.id === offer.one),
      j = p.party.findIndex((m) => m.id === offer.two);
    if (i < 0 || j < 0)
      fail(
        "A trade Pokémon moved out of its party. Cancel and create a fresh offer.",
      );
    if (
      fingerprint(sender.party[i]) !== offer.oneState ||
      fingerprint(p.party[j]) !== offer.twoState
    )
      fail(
        "A Pokémon changed after this offer. Create a fresh offer before accepting.",
      );
    [sender.party[i], p.party[j]] = [p.party[j], sender.party[i]];
    const evolutions = [];
    for (const [trainer, mon] of [
      [sender, sender.party[i]],
      [p, p.party[j]],
    ]) {
      if (!mon.held || mon.held !== "everstone") {
        const rules = (data.evolutions[mon.species] ?? []).filter(
          (r) =>
            r.evolution_trigger_id === "2" &&
            (!r.held_item_id || r.held_item_id.replace(/-/g, "") === mon.held),
        );
        if (
          rules.length === 1 &&
          Object.keys(rules[0]).every((k) =>
            [
              "to",
              "evolution_trigger_id",
              "held_item_id",
              "required_pokemon_form_id",
              "evolved_pokemon_form_id",
            ].includes(k),
          )
        )
          evolutions.push(game.evolve(mon, trainer, { traded: true, now }));
      }
    }
    for (const trainer of [sender, p])
      for (const mon of trainer.party)
        if (!trainer.dex.includes(mon.species)) trainer.dex.push(mon.species);
    tx.set(senderKey, sender);
    tx.set(`trade:${senderKey}`, null);
    tx.set(`offer:${wanted}`, null);
    showPair(c, "TRADE COMPLETE", "FOR", p.party[j], sender.party[i]);
    return panel(
      "🤝 *Trade complete!*",
      [
        `${mention(c, offer.from)} got *${label(sender.party[i])}*`,
        `${mention(c, c.actor)} got *${label(p.party[j])}*`,
      ],
      evolutions,
    );
  }
  return panel(
    "🤝 *TRADING*",
    "_Swap one party Pokémon with a friend. They have to accept before anything moves._",
  );
}
async function tournament(game, tx, p, c) {
  if (!c.isGroup) fail("Tournaments belong to groups.");
  const key = `tournament:${c.chat}`,
    now = game.now(),
    [sub] = c.args;
  let t = await tx.get(key);
  if (t && t.expires <= now) {
    tx.set(key, null);
    t = null;
  }
  if (sub === "create") {
    if (t && !t.winner) fail("A tournament already exists. Use tournament.");
    t = {
      id: randomUUID(),
      host: c.actor,
      players: [c.actor],
      queue: [],
      next: [],
      round: 1,
      started: false,
      winner: null,
      expires: now + 86400000,
    };
    tx.set(key, t);
    return panel(
      "🏆 *TOURNAMENT OPEN*",
      `_Hosted by ${mention(c, c.actor)} · for 2, 4 or 8 trainers · free to enter_`,
    );
  }
  if (!t) fail("No tournament here. Use tournament create.");
  if (sub === "join") {
    if (t.players.includes(c.actor))
      fail(
        t.started
          ? "You're already in this tournament."
          : `You're already in this tournament. It needs 2, 4 or 8 trainers and has ${t.players.length}.`,
      );
    if (t.started) fail("This tournament has already started.");
    if (t.players.length >= 8) fail("This tournament is full (8 trainers).");
    idle(p);
    ready(p);
    t.players.push(c.actor);
    tx.set(key, t);
    return `🎟️ ${mention(c, c.actor)} *is in!* · ${t.players.length}/8 trainers`;
  }
  if (sub === "start") {
    if (
      c.actor !== t.host ||
      t.started ||
      ![2, 4, 8].includes(t.players.length)
    )
      fail("The host starts with exactly 2, 4 or 8 players.");
    for (const actor of t.players) {
      const player = await game.load(tx, actor);
      idle(player);
      ready(player);
    }
    const seeded = [...t.players];
    for (let i = seeded.length - 1; i > 0; i--) {
      const j = integer(i + 1, game.rng);
      [seeded[i], seeded[j]] = [seeded[j], seeded[i]];
    }
    for (let i = 0; i < seeded.length; i += 2)
      t.queue.push(seeded.slice(i, i + 2));
    t.started = true;
    t.pairDue = now + 900000;
    tx.set(key, t);
  }
  if (sub === "cancel") {
    if (c.actor !== t.host || t.started)
      fail("Only the host can cancel before the bracket starts.");
    tx.set(key, null);
    return "🚫 *Tournament cancelled.*";
  }
  if (sub === "battle") {
    if (!t.started || t.winner || !t.queue[0]?.includes(c.actor))
      fail("Only the current bracket pair can start its match.");
    const pair = t.queue[0],
      target = pair.find((a) => a !== c.actor);
    const battle = await game.begin(tx, p, c, {
      mode: "tournament",
      target,
      tournament: t.id,
    });
    return game.status(battle, c);
  }
  if (sub === "withdraw" || sub === "claim") {
    idle(p);
    if (!t.started) {
      if (
        sub !== "withdraw" ||
        c.actor === t.host ||
        !t.players.includes(c.actor)
      )
        fail("The host cancels registration; registered guests can withdraw.");
      t.players = t.players.filter((actor) => actor !== c.actor);
      tx.set(key, t);
      return "🚫 *You left the tournament.*";
    }
    const pair = t.queue[0];
    if (t.winner || !pair?.includes(c.actor))
      fail("Only the current bracket pair can withdraw or claim.");
    const battle = await tx.get(`b:${c.chat}`);
    if (battle?.tournament === t.id && battle.expires > now)
      fail(
        "Finish, forfeit or claim the active battle through battle commands first.",
      );
    if (sub === "claim" && now < (t.pairDue ?? t.expires))
      fail("An unplayed bracket pair allows a timeout claim after 15 minutes.");
    const winner =
      sub === "claim" ? c.actor : pair.find((actor) => actor !== c.actor);
    advanceBracket(t, winner, now);
    if (t.winner) {
      const champion = winner === c.actor ? p : await game.load(tx, winner);
      champion.rpg.tournamentWins++;
      tx.set(profileKey(winner), champion);
    }
    tx.set(key, t);
    return panel(
      sub === "claim"
        ? `🏆 ${mention(c, c.actor)} *wins: the match was never played.*`
        : `🏳️ ${mention(c, c.actor)} *withdrew.*`,
      t.winner
        ? `👑 ${mention(c, t.winner)} is the tournament champion!`
        : "_The bracket moves on._",
    );
  }
  const names = (actors) => actors.map((actor) => mention(c, actor));
  return panel(
    `🏆 *TOURNAMENT · Round ${t.round}*`,
    ["👥 *Trainers*", names(t.players).join(" · ")],
    t.winner
      ? `👑 *Champion:* ${mention(c, t.winner)}`
      : t.started
        ? [
            `⚔️ *Now:* ${names(t.queue[0]).join(" 🆚 ")}`,
            `🎯 *Matches left this round:* ${t.queue.length}`,
          ]
        : `🎟️ *Registration is open* · ${t.players.length}/8`,
    t.started &&
      !t.winner &&
      `_No-show? \`${c.prefix ?? "-"}tournament claim\` works after 15 minutes, and \`${c.prefix ?? "-"}tournament withdraw\` gives up a match._`,
  );
}
function advanceBracket(t, winner, now) {
  t.next.push(winner);
  t.queue.shift();
  if (!t.queue.length) {
    if (t.next.length === 1) t.winner = t.next[0];
    else {
      for (let i = 0; i < t.next.length; i += 2)
        t.queue.push(t.next.slice(i, i + 2));
      t.next = [];
      t.round++;
    }
  }
  t.pairDue = now + 900000;
}
async function raid(game, tx, p, c) {
  if (!c.isGroup || !p.rpg.champion)
    fail("Co-op raids require the Champion title and a group.");
  const key = `raid:${c.chat}`,
    now = game.now(),
    [sub, a, id, turn] = c.args;
  const rewardKey = `raid-reward:${profileKey(c.actor)}`;
  if (sub === "claim") {
    const reward = await tx.get(rewardKey);
    if (!reward)
      return "🎁 *No raid rewards waiting.* You earn them when a raid you joined wins.";
    if (p.coins + reward.coins > 1000000000)
      fail(
        "Spend some NC before claiming this reward; your pending reward remains saved.",
      );
    credit(p, reward.coins);
    p.rpg.raidWins += reward.wins;
    tx.set(rewardKey, null);
    return panel("🏆 *RAID REWARD*", [
      row("🪙", "Received", `+${reward.coins.toLocaleString("en-US")} NC`),
      row("🐉", "Raids won", reward.wins),
      row("💰", "Balance", `${p.coins.toLocaleString("en-US")} NC`),
    ]);
  }
  let raid = await tx.get(key);
  if (sub === "start") {
    idle(p);
    ready(p);
    if (raid && raid.expires > now && !raid.done)
      fail("A raid is already active.");
    if (raid && now - raid.started < 3600000)
      fail("One group raid may start per hour.");
    pay(p, 500);
    const boss = createPokemon(384, 60, game.rng);
    boss.hp = stats(boss)[0];
    raid = {
      id: randomUUID(),
      boss,
      maxHP: boss.hp,
      turn: 0,
      players: [],
      ready: {},
      states: {},
      started: now,
      expires: now + 1200000,
      done: false,
    };
    tx.set(key, raid);
  }
  if (!raid || raid.expires <= now)
    fail(
      "No active raid. raid start costs 500 NC and opens a twenty-minute co-op boss.",
    );
  if (sub === "fight") {
    idle(p);
    ready(p);
    if (raid.done) fail("This raid is already complete.");
    // Buttons also name their raid and turn; a typed attack is for right now.
    if (id !== undefined && (id !== raid.id || String(raid.turn) !== turn))
      fail("Raid controls are out of date. Request raid for the current turn.");
    if (raid.ready[c.actor] !== undefined && now - raid.ready[c.actor] < 8000)
      fail("Wait 8 seconds between raid actions.");
    if (!raid.players.includes(c.actor)) {
      if (raid.players.length >= 12)
        fail("Raid participant limit reached (12).");
      raid.players.push(c.actor);
    }
    const lead = p.party.find((m) => m.hp > 0),
      battle = {
        teams: [[lead], [raid.boss]],
        active: [0, 0],
        turn: 0,
        result: null,
        entered: [
          raid.states[c.actor]?.monId ?? null,
          raid.bossEntered ?? null,
        ],
        weather: raid.weather,
      };
    if (raid.states[c.actor]?.monId === lead.id)
      Object.assign(lead, raid.states[c.actor].volatile);
    round(
      battle,
      [{ kind: "move", slot: count(a, 4) }, ai(raid.boss, lead)],
      game.rng,
    );
    raid.states[c.actor] = {
      monId: lead.id,
      volatile: Object.fromEntries(
        VOLATILE.filter((key) => Object.hasOwn(lead, key)).map((key) => [
          key,
          structuredClone(lead[key]),
        ]),
      ),
    };
    raid.bossEntered = battle.entered[1];
    raid.weather = battle.weather;
    const toxic = lead.toxic;
    clean(lead);
    if (toxic) lead.toxic = toxic;
    raid.turn++;
    raid.ready[c.actor] = now;
    if (raid.boss.hp <= 0) {
      raid.done = true;
      for (const actor of raid.players) {
        const key = `raid-reward:${profileKey(actor)}`,
          reward = (await tx.get(key)) ?? { coins: 0, wins: 0 };
        reward.coins += 1500;
        reward.wins++;
        if (
          !Number.isSafeInteger(reward.coins) ||
          !Number.isSafeInteger(reward.wins)
        )
          throw new Error("Raid reward limit reached");
        tx.set(key, reward);
      }
      tx.set(key, raid);
      return panel(
        "🏆 *RAID CLEARED!*",
        raid.players.map((actor) => mention(c, actor)).join(" · "),
        "_Everyone here earned 1,500 NC. Each of you collects your own._",
      );
    }
    if (raid.turn >= 80) {
      raid.done = true;
      tx.set(key, raid);
      return "💨 *The boss escaped* after 80 attacks. No rewards this time.";
    }
    tx.set(key, raid);
  } else showOne(c, raid.done ? "RAID COMPLETE" : "RAID BOSS", raid.boss);
  return panel(
    `🐉 *RAYQUAZA RAID · ${raid.done ? "complete" : `Turn ${raid.turn + 1}`}*`,
    [
      `❤️ *Boss:* ${hpBar(raid.boss.hp, raid.maxHP, 10)} · Lv.60`,
      row("👥", "Trainers", `${raid.players.length}/12`),
      row("🎁", "Reward", "1,500 NC each if you win"),
    ],
    !raid.done &&
      "_Your first healthy Pokémon attacks, and the boss hits back. Heal between attacks. The raid ends after 20 minutes or 80 attacks._",
  );
}
export async function completeAdventure(
  game,
  tx,
  b,
  players,
  result,
  reward,
  c = {},
) {
  let notes = "";
  if (b.mode === "story") {
    const p = players[0],
      id = b.story,
      trainer = TRAINERS[id];
    // Remembered so the guide asks for more training before the next try.
    if (result === 1)
      p.rpg.lostTo = { id, level: Math.max(...p.party.map((m) => m.level)) };
    else if (p.rpg.lostTo?.id === id) delete p.rpg.lostTo;
    if (result === 0 && reward) {
      if (!p.rpg.defeated.includes(id)) {
        p.rpg.defeated.push(id);
        credit(p, trainer.reward);
        notes += `\n🎖️ ${trainer.name} defeated${trainer.reward ? ` · +${trainer.reward.toLocaleString("en-US")} NC` : ""}.`;
      }
      if (CAMPAIGN_GYMS.includes(id) && !p.rpg.badges.includes(id))
        p.rpg.badges.push(id);
      const index = LEAGUE.indexOf(id);
      if (index >= 0 && p.rpg.league === index) {
        p.rpg.league++;
        if (id === "champion") {
          p.rpg.champion = true;
          notes +=
            "\n👑 *You are the Champion!* The ferry from Vermilion now goes to Hoenn.";
        }
      }
    } else if (result === 1 && LEAGUE.includes(id) && !p.rpg.champion) {
      // Forfeiting a League match is a defeat and resets the run, just like
      // losing the battle. Badges and story progress are preserved.
      p.rpg.league = 0;
      notes +=
        "\n🔁 League run reset. You keep your badges and story progress.";
    }
  }
  if (b.mode === "tournament" && typeof result === "number") {
    const key = `tournament:${b.chat}`,
      t = await tx.get(key);
    if (
      t?.id === b.tournament &&
      t.expires > game.now() &&
      t.queue[0]?.every((actor) => b.players.includes(actor))
    ) {
      advanceBracket(t, b.players[result], game.now());
      if (t.winner) players[result].rpg.tournamentWins++;
      tx.set(key, t);
      notes += t.winner
        ? `\n👑 ${mention(c, t.winner)} is the tournament champion!`
        : "\n🎯 The bracket moves on to the next match.";
    }
  }
  return notes;
}
