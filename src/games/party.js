import { randomBytes, randomInt } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { GameStore } from "../storage/game-store.js";
import { quizPrompts } from "../economy/puzzles.js";
import { displayName } from "../core/identity.js";

const species = Object.freeze([
  [1, "bulbasaur"],
  [4, "charmander"],
  [7, "squirtle"],
  [12, "butterfree"],
  [25, "pikachu"],
  [39, "jigglypuff"],
  [52, "meowth"],
  [54, "psyduck"],
  [94, "gengar"],
  [133, "eevee"],
  [143, "snorlax"],
  [149, "dragonite"],
  [152, "chikorita"],
  [155, "cyndaquil"],
  [158, "totodile"],
  [175, "togepi"],
  [252, "treecko"],
  [255, "torchic"],
  [258, "mudkip"],
  [280, "ralts"],
  [387, "turtwig"],
  [390, "chimchar"],
  [393, "piplup"],
  [448, "lucario"],
  [495, "snivy"],
  [498, "tepig"],
  [501, "oshawott"],
  [570, "zorua"],
  [650, "chespin"],
  [653, "fennekin"],
  [656, "froakie"],
  [778, "mimikyu"],
]);
const shuffle = (rows) => {
  const result = [...rows];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};
const fail = (message) => {
  throw new CommandError(message);
};
const quizRound = (game, now) => {
  const [question, answer, ...other] = quizPrompts[game.questions[game.round]];
  return {
    id: randomBytes(8).toString("hex"),
    question,
    answer,
    choices: shuffle([answer, ...other]),
    attempts: [],
    until: now + 60_000,
  };
};
const quizText = (game, prefix) =>
  "🧠 *Group Quiz · " +
  (game.round + 1) +
  "/" +
  game.questions.length +
  "*\n\n❓ *" +
  game.current.question +
  "*\n\n" +
  game.current.choices.map((value, i) => i + 1 + ". " + value).join("\n") +
  "\n\n💡 `" +
  prefix +
  "quizanswer <1–4>` · one try per player";
const quizGuard = ({ current, round }) => [
  "quiz",
  current.id ?? current.until,
  round,
];
const quizView = (game, prefix, lead = "") => ({
  text: lead + quizText(game, prefix),
  guard: quizGuard(game),
  public: true,
  quickChoices: true,
  buttons: game.current.choices.map((choice, index) => ({
    text: `${index + 1}. ${choice}`.slice(0, 40),
    command: `quizanswer ${index + 1}`,
  })),
});
const scoreboard = (game) => {
  const sorted = [...game.scores].sort((a, b) => b.points - a.points);
  return (
    "🏁 Group quiz finished.\n" +
    (sorted.length
      ? sorted
          .slice(0, 10)
          .map((row, i) => i + 1 + ". " + row.label + " · " + row.points)
          .join("\n")
      : "No correct answers this time.")
  );
};

export class PartyGames {
  constructor(store, config, now = Date.now) {
    this.db = new GameStore(store, config, "party-games");
    this.now = now;
  }
  handle(context) {
    const { command, chat, actor, signal, args, prefix, senderName } = context;
    const now = this.now();
    if (!actor)
      fail("Your WhatsApp identity is still syncing. Try again shortly.");
    return this.db.transaction(async (tx) => {
      if (command === "guesspokemon") {
        const key = "silhouette:" + chat;
        const game = await tx.get(key);
        const action = args[0]?.toLowerCase() ?? "start";
        if (action === "start" || action === "status") {
          if (game && game.until > now)
            return {
              sprite: game.sprite,
              text:
                "❓ Who's that Pokémon?\n" +
                prefix +
                "guesspokemon guess <species> · " +
                Math.ceil((game.until - now) / 1000) +
                "s left",
            };
          if (action === "status")
            return {
              text: game
                ? "Time's up. It was " + game.species + "."
                : "No silhouette round is active.",
            };
          const [sprite, name] = species[randomInt(species.length)];
          tx.set(key, {
            sprite,
            species: name,
            attempts: [],
            until: now + 60_000,
          });
          return {
            sprite,
            text:
              "❓ Who's that Pokémon?\n" +
              prefix +
              "guesspokemon guess <species> · 60 seconds",
          };
        }
        if (action !== "guess" || args.length < 2 || args.join(" ").length > 86)
          fail(
            "Use " + prefix + "guesspokemon start, status or guess <species>.",
          );
        if (!game || game.until <= now)
          return {
            text: game
              ? "Time's up. It was " + game.species + "."
              : "Start a silhouette round first.",
          };
        if (
          game.attempts.filter((entry) => entry === actor).length >= 2 ||
          game.attempts.length >= 100
        )
          fail("You've used your guesses for this round.");
        const guessed = args
          .slice(1)
          .join(" ")
          .toLowerCase()
          .replace(/[ _]+/g, "-");
        if (guessed === game.species) {
          tx.set(key, null);
          return {
            text: "✅ Correct. It was " + game.species + "!",
            sprite: game.sprite,
            reveal: true,
          };
        }
        game.attempts.push(actor);
        tx.set(key, game);
        return { text: "That's a different Pokémon." };
      }
      if (command === "groupmaze" || command === "signalsurvival")
        return groupMaze(tx, context, now);
      const key = "quiz:" + chat;
      const game = await tx.get(key);
      const action =
        command === "quizanswer"
          ? "answer"
          : command === "quizforfeit"
            ? "forfeit"
            : (args[0]?.toLowerCase() ?? "status");
      if (action === "start") {
        if (game && game.current.until + 120_000 > now)
          fail(
            "There's already a group quiz. Use " + prefix + "groupquiz status.",
          );
        const count = Number(args[1] ?? 5);
        if (!Number.isInteger(count) || count < 1 || count > quizPrompts.length)
          fail("Choose between 1 and " + quizPrompts.length + " questions.");
        const next = {
          host: actor,
          questions: shuffle(quizPrompts.map((_, i) => i)).slice(0, count),
          round: 0,
          scores: [],
        };
        next.current = quizRound(next, now);
        tx.set(key, next);
        return quizView(next, prefix);
      }
      if (!game)
        return {
          text: "Use " + prefix + "groupquiz start [number of questions].",
        };
      if (action === "forfeit" || action === "cancel") {
        if (actor !== game.host)
          fail("Only the quiz host can end this session.");
        tx.set(key, null);
        return { text: scoreboard(game) };
      }
      if (action !== "answer" && action !== "status" && action !== "next")
        fail("Use groupquiz start [count], status, next or forfeit.");
      const question = game.current;
      if (
        context.guard &&
        (JSON.stringify(context.guard) !== JSON.stringify(quizGuard(game)) ||
          question.until <= now)
      )
        fail(
          `That quiz question has ended. Use ${prefix}groupquiz status for current choices.`,
        );
      let result;
      if (question.until <= now) {
        result = "⌛ The answer was " + question.answer + ".";
      } else if (action === "answer") {
        const option = args[command === "quizanswer" ? 0 : 1];
        if (!/^[1-4]$/.test(option ?? ""))
          fail("Choose an answer from 1 to 4.");
        if (
          question.attempts.includes(actor) ||
          question.attempts.length >= 100
        )
          fail("You've already used your attempt for this question.");
        if (question.choices[Number(option) - 1] !== question.answer) {
          question.attempts.push(actor);
          tx.set(key, game);
          return { text: "That's incorrect. Another player can still answer." };
        }
        const row = game.scores.find((entry) => entry.actor === actor);
        if (row) row.points++;
        else
          game.scores.push({
            actor,
            label: displayName(senderName).slice(0, 45) || "Player",
            points: 1,
          });
        result = "✅ Correct. " + question.answer + ".";
      } else {
        return quizView(game, prefix);
      }
      game.round++;
      if (game.round >= game.questions.length) {
        tx.set(key, null);
        return { text: result + "\n\n" + scoreboard(game) };
      }
      game.current = quizRound(game, now);
      tx.set(key, game);
      return quizView(game, prefix, result + "\n\n");
    }, signal);
  }
}

const playerCount = ({ players }) =>
  `${players.length} player${players.length === 1 ? "" : "s"}`;

async function groupMaze(
  tx,
  { command, args, chat, actor, senderName, prefix },
  now,
) {
  const signalGame = command === "signalsurvival";
  const key = command + ":" + chat;
  const turnLength = signalGame ? 15_000 : 30_000;
  const game = await tx.get(key);
  const action = args[0]?.toLowerCase() ?? "status";
  if (action === "start") {
    if (game && game.until + 120_000 > now)
      fail("A group maze is already open.");
    tx.set(key, {
      host: actor,
      players: [
        { actor, label: displayName(senderName).slice(0, 45) || "Player" },
      ],
      round: 0,
      until: now + 60_000,
    });
    return {
      text:
        (signalGame ? "🚦 *SIGNAL SURVIVAL*" : "🧭 *GROUP MAZE*") +
        "\n\n🎟️ *Entry:* free\n👥 *Players:* 1/32\n\n_The host can begin once two players have joined._",
      public: true,
      buttons: [
        { text: "Join", command: command + " join" },
        { text: "Begin (host)", command: command + " begin" },
        { text: "Cancel (host)", command: command + " cancel" },
      ],
    };
  }
  if (!game)
    return { text: "Use " + prefix + command + " start to open a lobby." };
  if (action === "cancel") {
    if (actor !== game.host) fail("Only the host can cancel this game.");
    tx.set(key, null);
    return { text: "Game cancelled." };
  }
  const selected = game.players.find((player) => player.actor === actor);
  if (action === "join") {
    if (game.round || game.until <= now) fail("That lobby is closed.");
    if (selected || game.players.length >= 32)
      fail("You've joined already or the lobby is full.");
    game.players.push({
      actor,
      label: displayName(senderName).slice(0, 45) || "Player",
    });
    tx.set(key, game);
    return {
      text: "✅ Joined · " + playerCount(game) + ".",
      buttons: [{ text: "Begin (host)", command: command + " begin" }],
    };
  }
  if (action === "begin") {
    if (
      actor !== game.host ||
      game.round ||
      game.players.length < 2 ||
      game.until <= now
    )
      fail("Only the host can start an open lobby with at least two players.");
    game.round = 1;
  } else if (game.round && action === "vote" && game.until > now) {
    if (!selected || !/^[abc]$/.test(args[1] ?? ""))
      fail("Active players can vote for path a, b or c.");
    selected.vote = args[1];
    if (game.players.some((player) => !player.vote)) {
      tx.set(key, game);
      return {
        text: "Vote saved. Wait for the other players or the round deadline.",
      };
    }
  } else if (
    action === "peek" &&
    !signalGame &&
    game.round &&
    game.until > now
  ) {
    if (!selected) fail("Only active players can peek.");
    return {
      text:
        "One blocked path is " +
        "abc"[("abc".indexOf(game.safe) + 1) % 3].toUpperCase() +
        ".",
    };
  } else if (
    !game.round ||
    game.until > now ||
    !["status", "next", "vote"].includes(action)
  ) {
    return {
      text: game.round
        ? "Round " +
          game.round +
          "/5 · " +
          game.players.length +
          " remaining. Use " +
          prefix +
          command +
          " vote a|b|c." +
          (signalGame ? "\nSignal: " + game.safe.toUpperCase() : "")
        : "Lobby · " +
          playerCount(game) +
          ". Use " +
          prefix +
          command +
          " join. The host can begin or cancel.",
    };
  }
  let result = "";
  if (game.safe) {
    game.players = game.players.filter((player) => player.vote === game.safe);
    result =
      "Safe path: " +
      game.safe.toUpperCase() +
      ". " +
      game.players.length +
      " survived.\n";
    if (game.players.length < 2 || game.round === 5) {
      tx.set(key, null);
      return {
        text:
          result +
          (game.players.length
            ? "🏆 " + game.players.map((player) => player.label).join(", ")
            : "The game ended without a winner."),
      };
    }
    game.round++;
  }
  game.safe = "abc"[randomInt(3)];
  game.until = now + turnLength;
  for (const player of game.players) delete player.vote;
  tx.set(key, game);
  return {
    public: true,
    buttons: ["a", "b", "c"].map((path) => ({
      text: "Path " + path.toUpperCase(),
      command: command + " vote " + path,
    })),
    text:
      result +
      (signalGame ? "🚦 Round " : "🧭 Round ") +
      game.round +
      "/5 · " +
      prefix +
      command +
      " vote a|b|c · " +
      turnLength / 1000 +
      " seconds" +
      (signalGame ? "\nSignal: " + game.safe.toUpperCase() : ""),
  };
}
