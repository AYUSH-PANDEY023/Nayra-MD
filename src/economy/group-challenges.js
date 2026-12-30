import { randomInt } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { bar, code, duration, money, panel, row, tips } from "./format.js";

const puzzles = [
  {
    clue: "The alarm logs show that the missing artifact left through the wet courtyard. One suspect’s dry shoes rule them out and the other wears smooth soles. A zigzag print leads away from the gate.",
    suspects: ["Ari · dry boots", "Jo · smooth soles", "Kit · zigzag soles"],
    answer: "3",
  },
  {
    clue: "The only entrance opened with a brass staff key. The spare was sealed all day and the new intern has a silver visitor badge.",
    suspects: [
      "Drew · brass key",
      "Sam · sealed spare",
      "Alex · visitor badge",
    ],
    answer: "1",
  },
  {
    clue: "The curator heard a bicycle bell. A fresh pair of narrow tire tracks runs from the door to the street.",
    suspects: ["Rey · walking", "Lee · bicycle", "Em · car"],
    answer: "2",
  },
];
const fail = (text) => {
  throw new CommandError(text);
};

export const groupChallengeCommands = new Set([
  "thiefhunt",
  "murdercase",
  "guess",
  "jackpotrace",
  "squid",
]);

export async function refundRace(tx, key, game, wallet) {
  for (const jid of game.players) {
    const entrant = await wallet.account(jid);
    wallet.creditSeller(entrant, 100, "race-expired-refund");
    wallet.save(jid, entrant);
  }
  tx.set(key, null);
}

export async function groupChallenge(tx, player, c, wallet) {
  const { command, args, actor, chat, prefix, now } = c;
  const buttons = (...items) => {
    c.cardButtons = items.map(([text, command]) => ({ text, command }));
  };
  // The suspects nobody has ruled out yet, for anyone in the group to tap.
  const suspectButtons = (game) =>
    buttons(
      ...puzzles[game.index].suspects.flatMap((entry, i) =>
        game.tried.includes(String(i + 1))
          ? []
          : [[entry.split(" · ")[0], `guess ${i + 1}`]],
      ),
    );
  if (!c.isGroup) fail("Play this challenge in a group.");
  if (["thiefhunt", "murdercase", "guess"].includes(command)) {
    const key = `case:${chat}`;
    let game = await tx.get(key);
    if (command === "guess") {
      if (!game || game.until <= now || game.done)
        fail(
          `There is no open case in this group. Start one with ${prefix}thiefhunt or ${prefix}murdercase.`,
        );
      if (args.length !== 1 || !/^[1-3]$/.test(args[0]))
        fail(`Use ${prefix}guess <suspect 1–3>.`);
      if (game.tried.includes(args[0]))
        fail("That suspect has already been ruled out.");
      const current = puzzles[game.index];
      game.done = args[0] === current.answer || game.tried.length === 1;
      game.tried.push(args[0]);
      tx.set(key, game);
      if (game.done)
        return panel(
          args[0] === current.answer ? "🎉 *CASE SOLVED!*" : "🔒 *CASE CLOSED*",
          `The clue pointed to *${current.suspects[Number(current.answer) - 1]}*.`,
        );
      suspectButtons(game);
      return "That suspect is cleared. One guess remains for the group.";
    }
    if (!game || game.until <= now || game.done) {
      game = {
        index: randomInt(puzzles.length),
        until: now + 120_000,
        tried: [],
        done: false,
      };
      tx.set(key, game);
    }
    const { clue, suspects } = puzzles[game.index];
    suspectButtons(game);
    const left = 2 - game.tried.length;
    return panel(
      `🔎 *${command === "murdercase" ? "DETECTIVE CASE" : "THIEF HUNT"}*`,
      `🧩 ${clue}`,
      [
        "*Suspects*",
        ...suspects.map((entry, i) =>
          game.tried.includes(String(i + 1))
            ? `❌ ~${entry}~`
            : `${i + 1}. ${entry}`,
        ),
      ],
      `${tips(prefix, "guess <1–3>")}\n_${left} ${left === 1 ? "guess" : "guesses"} left for the whole group._`,
    );
  }
  const jackpot = command === "jackpotrace";
  const fee = jackpot ? 100 : 0;
  const key = `${command}:${chat}`;
  let game = await tx.get(key);
  const [action = "status", choice] = args;
  const instructions = `${prefix}${command} start · ${prefix}${command} join · ${prefix}${command} status`;
  const title = jackpot ? "JACKPOT RACE" : "SIGNAL RACE";
  const account = (id) => (id === actor ? player : wallet.account(id));
  if (game && game.until <= now) {
    if (fee) await refundRace(tx, key, game, { ...wallet, account });
    else tx.set(key, null);
    buttons(["Start a round", `${command} start`]);
    return `The round expired.${fee ? " All entry fees were refunded." : ""} Start a new one with ${prefix}${command} start.`;
  }
  if (action === "start" || action === "join") {
    if (action === "start") {
      if (game) fail("A round is already open.");
      game = {
        players: [],
        leader: actor,
        until: now + 120_000,
      };
    } else if (!game || game.prompt) fail("There is no open lobby to join.");
    if (game.players.includes(actor)) fail("You already joined this round.");
    if (game.players.length >= 10) fail("The round is full.");
    if (fee) wallet.debit(player, fee);
    game.players.push(actor);
    tx.set(key, game);
  } else if (action === "go") {
    if (
      !game ||
      game.prompt ||
      game.leader !== actor ||
      game.players.length < 2
    )
      fail(
        "The host can start the puzzle once two or more players have joined.",
      );
    const a = randomInt(10, 40),
      b = randomInt(2, 12);
    game.prompt = jackpot
      ? `What is ${a} × ${b}?`
      : `The gate opens on an even number. What is the first even number after ${a}?`;
    game.answer = String(jackpot ? a * b : a + (a % 2 ? 1 : 2));
    game.until = now + 40_000;
    tx.set(key, game);
  } else if (action === "answer") {
    if (!game?.prompt || !game.players.includes(actor))
      fail("Only players in this active round can answer.");
    if (!/^\d{1,6}$/.test(choice ?? "") || args.length !== 2)
      fail(`Answer with a number, for example ${prefix}${command} answer 24.`);
    if (choice !== game.answer)
      fail("Incorrect. You may try again until time expires.");
    const payout = fee * game.players.length;
    if (payout) wallet.creditSeller(player, payout, "race-winnings");
    tx.set(key, null);
    buttons(["New round", `${command} start`]);
    return panel(
      `🏆 *${title} WON!*`,
      "✅ Correct, you were the first.",
      payout > 0 && row("💰", "Payout", money(payout)),
    );
  } else if (action !== "status") fail(`Use ${instructions}.`);
  if (!game) {
    buttons(["Start a round", `${command} start`]);
    return panel(
      `🏁 *${title}*`,
      [
        row("🎟️", "Entry", fee ? money(fee) : "free"),
        row(
          "🏆",
          "Prize",
          fee ? "the first correct answer wins the pot" : "bragging rights",
        ),
        row("👥", "Players", "2 to 10"),
      ],
      tips(prefix, `${command} start`, `${command} join`),
    );
  }
  const left = Math.ceil((game.until - now) / 1000);
  if (game.prompt) {
    buttons();
    return panel(
      `🏁 *${title}*`,
      `❓ *${game.prompt}*`,
      `Answer with ${code(prefix, `${command} answer <number>`)}\n⏳ _${left} seconds left_`,
    );
  }
  buttons(["Join", `${command} join`], ["Begin (host)", `${command} go`]);
  return panel(
    `🏁 *${title} · LOBBY*`,
    [
      row("👥", "Players", `${game.players.length}/10`),
      `      ${bar(game.players.length, 10, 10, false)}`,
      row("🎟️", "Entry", fee ? money(fee) : "free"),
      row("⏳", "Closes in", duration(left * 1000)),
    ],
    tips(prefix, `${command} join`, `${command} go`),
  );
}
