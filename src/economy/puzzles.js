import { randomBytes, randomInt } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { panel, tips } from "./format.js";

const size = 6;
const cells = size * size;
const symbols = ["🍓", "🍇", "🍊", "🍋", "🥝", "🍑"];
const games = {
  ms: "Minesweeper",
  maze: "Maze",
  memorygame: "Memory Match",
  quiz: "Quick Quiz",
  glassbridge: "Glass Bridge",
};
const icons = {
  ms: "💣",
  maze: "🧭",
  memorygame: "🃏",
  quiz: "🧠",
  glassbridge: "🌉",
};
const directions = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
export const quizPrompts = [
  ["Which planet has the shortest year?", "Mercury", "Mars", "Venus", "Earth"],
  ["What is the chemical symbol for silver?", "Ag", "Au", "Si", "Sv"],
  ["How many squares are on a chessboard?", "64", "48", "72", "81"],
  ["Which ocean is the largest?", "Pacific", "Atlantic", "Indian", "Arctic"],
  ["Which body organ makes insulin?", "Pancreas", "Heart", "Brain", "Lung"],
  ["What is the smallest prime number?", "2", "1", "3", "0"],
  ["Which moon orbits Saturn?", "Titan", "Phobos", "Io", "Europa"],
  [
    "Which element has atomic number 1?",
    "Hydrogen",
    "Helium",
    "Carbon",
    "Oxygen",
  ],
];

function shuffled(values) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function nearby(cell, diagonals = false) {
  const row = Math.floor(cell / size),
    col = cell % size;
  const offsets = diagonals
    ? [...Object.values(directions), [-1, -1], [-1, 1], [1, -1], [1, 1]]
    : Object.values(directions);
  return offsets.flatMap(([dr, dc]) => {
    const r = row + dr,
      c = col + dc;
    return r >= 0 && c >= 0 && r < size && c < size ? [r * size + c] : [];
  });
}

function newMaze() {
  const open = Array(cells).fill(false);
  let row = 0,
    col = 0;
  open[0] = true;
  while (row + col < 2 * (size - 1)) {
    if (col === size - 1 || (row < size - 1 && randomInt(2))) row++;
    else col++;
    open[row * size + col] = true;
  }
  for (let i = 0; i < cells; i++) if (randomInt(5) < 2) open[i] = true;
  return { open, at: 0 };
}

function mineAction(game, action, value) {
  if (!/^[a-f][1-6]$/.test(value ?? ""))
    throw new CommandError("Choose a square from A1 to F6.");
  const cell = "abcdef".indexOf(value[0]) * size + Number(value[1]) - 1;
  if (game.revealed.includes(cell))
    throw new CommandError("That square is already open.");
  if (action === "flag") {
    game.flags = game.flags.includes(cell)
      ? game.flags.filter((flag) => flag !== cell)
      : [...game.flags, cell];
    return;
  }
  if (game.flags.includes(cell))
    throw new CommandError("Remove the flag before opening that square.");
  game.mines ??= shuffled(
    Array.from({ length: cells }, (_, i) => i).filter(
      (i) => i !== cell && !nearby(cell, true).includes(i),
    ),
  ).slice(0, 6);
  if (game.mines.includes(cell)) {
    game.result = "💥 Hit a mine. Start a new board to try again.";
    return;
  }
  const pending = [cell];
  while (pending.length) {
    const next = pending.pop();
    if (game.revealed.includes(next) || game.flags.includes(next)) continue;
    game.revealed.push(next);
    const neighbors = nearby(next, true);
    if (!neighbors.some((i) => game.mines.includes(i)))
      pending.push(...neighbors);
  }
  if (game.revealed.length === cells - game.mines.length)
    game.result = "🏆 All safe squares cleared!";
}

export function puzzleCommand(p, { command, args, prefix, now, chat }, reward) {
  p.puzzles ??= {};
  const [requested, first, second] = args.map((value) => value.toLowerCase());
  let game = p.puzzles[command];
  const isCurrent = game && game.chat === chat && game.expires > now;
  const action = requested ?? (isCurrent ? "status" : "new");
  if (action === "new") {
    if (requested && args.length > 1)
      throw new CommandError(`Use ${prefix}${command} new.`);
    if (command === "quiz" && isCurrent && !game.result)
      throw new CommandError("Answer your current quiz first.");
    game = { chat, expires: now + (command === "quiz" ? 30_000 : 86_400_000) };
    if (command === "maze") Object.assign(game, newMaze());
    if (command === "glassbridge")
      Object.assign(game, {
        bridge: Array.from({ length: 5 }, () => randomInt(2)),
        at: 0,
      });
    if (command === "ms") Object.assign(game, { revealed: [], flags: [] });
    if (command === "memorygame")
      Object.assign(game, {
        deck: shuffled([...symbols, ...symbols]),
        found: [],
        turns: 0,
      });
    if (command === "quiz") {
      const [question, answer, ...rest] =
        quizPrompts[randomInt(quizPrompts.length)];
      Object.assign(game, {
        id: randomBytes(3).toString("hex"),
        question,
        answer,
        options: shuffled([answer, ...rest]),
      });
    }
    p.puzzles[command] = game;
  } else {
    if (!isCurrent)
      throw new CommandError(
        `No current game here. Use ${prefix}${command} new.`,
      );
    if (action === "quit") {
      delete p.puzzles[command];
      return panel("👋 *GAME CLOSED*", tips(prefix, `${command} new`));
    }
    if (action !== "status") {
      if (game.result)
        throw new CommandError(
          `This round is over. Use ${prefix}${command} new.`,
        );
      if (command === "glassbridge" && ["left", "right"].includes(action)) {
        if (Number(action === "right") !== game.bridge[game.at])
          game.result = "The panel cracked. Start a new bridge to try again.";
        else if (++game.at === game.bridge.length)
          game.result = "🏆 You crossed the bridge!";
      } else if (command === "ms" && ["reveal", "flag"].includes(action))
        mineAction(game, action, first);
      else if (command === "maze" && Object.hasOwn(directions, action)) {
        const [dr, dc] = directions[action];
        const r = Math.floor(game.at / size) + dr,
          c = (game.at % size) + dc;
        if (
          r < 0 ||
          r >= size ||
          c < 0 ||
          c >= size ||
          !game.open[r * size + c]
        )
          throw new CommandError("That route is blocked.");
        game.at = r * size + c;
        if (game.at === cells - 1) game.result = "🏆 You reached the exit!";
      } else if (command === "memorygame" && action === "flip") {
        if (
          ![first, second].every((value) =>
            /^(?:[1-9]|1[0-2])$/.test(value ?? ""),
          ) ||
          first === second
        )
          throw new CommandError("Choose two different cards from 1 to 12.");
        const [a, b] = [Number(first) - 1, Number(second) - 1];
        if ([a, b].some((index) => game.found.includes(index)))
          throw new CommandError("Choose two cards you haven’t matched yet.");
        game.turns++;
        game.last = `${first} ${game.deck[a]} · ${second} ${game.deck[b]}`;
        if (game.deck[a] === game.deck[b]) game.found.push(a, b);
        if (game.found.length === game.deck.length)
          game.result = `🏆 All pairs found in ${game.turns} turns!`;
      } else if (command === "quiz" && action === "answer") {
        // Buttons also name their round, so an old card can't answer a new one.
        const [round, letter] =
          second === undefined ? [game.id, first] : [first, second];
        if (!/^[a-d]$/.test(letter ?? ""))
          throw new CommandError(
            `Answer with a letter, for example ${prefix}quiz answer b.`,
          );
        if (round !== game.id)
          throw new CommandError(
            `That button is from an older question. Use ${prefix}quiz to see the current one.`,
          );
        const picked = game.options["abcd".indexOf(letter)];
        if (picked === game.answer) {
          const day = Math.floor(now / 86_400_000);
          if (p.quizDaily?.day !== day) p.quizDaily = { day, wins: 0 };
          if (p.quizDaily.wins < 5) {
            reward(50);
            p.quizDaily.wins++;
            p.stats.quizWins = (p.stats.quizWins ?? 0) + 1;
            game.result = `✅ Correct. ${game.answer} earns you 50 NCR.`;
          } else
            game.result = `✅ Correct. ${game.answer} is the answer. You’ve reached today’s five ranked wins.`;
        } else game.result = `The correct answer was ${game.answer}.`;
      } else
        throw new CommandError(
          `Use ${prefix}${command} status to see the available moves.`,
        );
    }
  }
  const heading = `${icons[command]} *${games[command].toUpperCase()}*`;
  if (command === "glassbridge") {
    const cracked = game.result && !game.result.startsWith("🏆");
    const panels = Array.from({ length: game.bridge.length }, (_, i) =>
      i < game.at ? "✅" : i === game.at ? (cracked ? "💥" : "🧍") : "🟦",
    ).join(" ");
    return panel(
      [
        heading,
        `_Panel ${Math.min(game.at + 1, game.bridge.length)} of ${game.bridge.length}_`,
      ],
      `🏁 ${panels} 🏆`,
      game.result
        ? `*${game.result}*`
        : [
            "_One side of each panel is safe glass. Guess left or right._",
            tips(prefix, "glassbridge left", "glassbridge right"),
          ],
    );
  }
  if (command === "quiz") {
    if (game.result) return panel(heading, `*${game.result}*`);
    return panel(
      [heading, `⏳ _${Math.ceil((game.expires - now) / 1000)} seconds left_`],
      `❓ *${game.question}*`,
      game.options.map((option, i) => `*${"ABCD"[i]}.* ${option}`),
      tips(prefix, "quiz answer <A–D>"),
    );
  }
  if (command === "memorygame") {
    const hidden = [
      "1️⃣",
      "2️⃣",
      "3️⃣",
      "4️⃣",
      "5️⃣",
      "6️⃣",
      "7️⃣",
      "8️⃣",
      "9️⃣",
      "🔟",
      "⓫",
      "⓬",
    ];
    const board = game.deck.map((symbol, i) =>
      game.found.includes(i) ? symbol : hidden[i],
    );
    return panel(
      [
        heading,
        `_Pairs ${game.found.length / 2}/${game.deck.length / 2} · turn ${game.turns}_`,
      ],
      [0, 4, 8].map((i) => board.slice(i, i + 4).join("  ")),
      game.last && `👀 *Last flip:* ${game.last}`,
      game.result
        ? `*${game.result}*`
        : tips(prefix, "memorygame flip <first> <second>"),
    );
  }
  // Emoji grids line up on phones without a monospace block.
  const columns = "⬛" + ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣"].join("");
  const rows = ["🇦", "🇧", "🇨", "🇩", "🇪", "🇫"];
  const board = (get) =>
    [
      columns,
      ...Array.from(
        { length: size },
        (_, r) =>
          rows[r] +
          Array.from({ length: size }, (_, c) => get(r * size + c)).join(""),
      ),
    ].join("\n");
  const numbers = ["⬜", "1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣"];
  if (command === "maze")
    return panel(
      [heading, "_🧍 you · 🚪 exit · ⬜ path · ⬛ wall_"],
      board((i) =>
        i === game.at
          ? "🧍"
          : i === cells - 1
            ? "🚪"
            : game.open[i]
              ? "⬜"
              : "⬛",
      ),
      game.result
        ? `*${game.result}*`
        : tips(prefix, "maze up", "maze down", "maze left", "maze right"),
    );
  return panel(
    [heading, `_${game.mines?.length ?? 6} mines · 🟦 hidden · 🚩 flag_`],
    board((i) =>
      game.result && game.mines?.includes(i)
        ? "💣"
        : game.flags.includes(i)
          ? "🚩"
          : game.revealed.includes(i)
            ? numbers[
                nearby(i, true).filter((j) => game.mines.includes(j)).length
              ]
            : "🟦",
    ),
    game.result
      ? `*${game.result}*`
      : tips(prefix, "ms reveal A1", "ms flag A1"),
  );
}
