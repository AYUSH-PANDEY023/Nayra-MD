import { createHash, randomBytes } from "node:crypto";
import { Chess } from "chess.js";
import { GameStore, receiptText } from "../storage/game-store.js";
import { CommandError } from "../core/moderation.js";
import { panel, tips } from "../economy/format.js";

const keyFor = (kind, chat) =>
  `${kind}:${createHash("sha256").update(chat).digest("hex")}`;
const titles = { chess: "Chess", ttt: "Tic-tac-toe", connect4: "Connect Four" };
const moveHelp = {
  chess: "move e2e4 (promotion: a7a8q)",
  ttt: "mark a1 (positions a1–c3, or 1–9)",
  connect4: "drop 1 (columns 1–7)",
};
const tag = (id) => `@${id.split("@")[0]}`;
const icons = { chess: "♟️", ttt: "⭕", connect4: "🔴" };
const pieces = {
  chess: ["⚪ White", "⚫ Black"],
  ttt: ["❌", "⭕"],
  connect4: ["🔴", "🟡"],
};
const keycaps = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣"];
const turnTime = (kind) => (kind === "chess" ? 300_000 : 120_000);
const validPlayer = (id) => /^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(id ?? "");
const fail = (message) => {
  throw new CommandError(message);
};
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const square = (i) => `${"abc"[Math.floor(i / 3)]}${(i % 3) + 1}`;
const connectWidth = 7;
const connectHeight = 6;

export function chessPosition(game) {
  const chess = new Chess();
  for (const move of game.moves) chess.move(move);
  return chess;
}

export class BoardGames {
  constructor(store, config, { now = Date.now } = {}) {
    this.db = new GameStore(store, config, "board-games");
    this.now = now;
  }
  activeMatches(chat, signal) {
    return this.db.transaction(async (tx) => {
      const now = this.now();
      const records = await Promise.all(
        Object.keys(titles).map((kind) => tx.get(keyFor(kind, chat))),
      );
      return records
        .filter(
          (game) =>
            game &&
            ["active", "pending"].includes(game.status) &&
            game.deadline > now,
        )
        .map((game) => ({
          kind: game.kind,
          status: game.status,
          players: game.players,
          next: game.status === "active" ? game.players[game.turn] : null,
          deadline: game.deadline,
          progress: game.moves.length,
          lastMove: game.moves.length
            ? game.kind === "chess"
              ? game.moves.at(-1)
              : game.kind === "ttt"
                ? square(game.moves.at(-1))
                : "Column " + (game.moves.at(-1) + 1)
            : null,
          lastMoveAt:
            game.lastMoveAt ??
            (game.moves.length ? game.deadline - turnTime(game.kind) : null),
        }));
    }, signal);
  }
  help(kind, prefix) {
    return {
      text: panel(
        [
          `${icons[kind]} *${titles[kind].toUpperCase()}*`,
          "_Free play · any group · one match per group_",
        ],
        [
          "🎮 *Commands*",
          `\`${prefix}${kind} challenge @player\` · or reply to their message`,
          `\`${prefix}${kind} accept\` · \`${prefix}${kind} ${moveHelp[kind]}\``,
          `\`${prefix}${kind} moves [page]\` · \`${prefix}${kind} status\``,
          `\`${prefix}${kind} draw\` · \`${prefix}${kind} resign\` · \`${prefix}${kind} cancel\``,
        ],
        [
          "📜 *Rules*",
          `_The challenger moves first. Accept within 2 minutes; each turn has ${kind === "chess" ? "5" : "2"} minutes. Matches are saved automatically._`,
          kind === "chess"
            ? "_Castling, en passant, promotion and natural draws are supported. A match is drawn after 600 half-moves._"
            : kind === "ttt"
              ? "_Get three in a row. Squares are a1–c3 (row letter, column number)._"
              : "_Connect four in a row: across, down or diagonally._",
        ],
      ),
    };
  }
  finish(game, result, winner = null) {
    game.status = "finished";
    game.result = result;
    game.winner = winner;
    game.drawOffer = null;
    game.revision++;
  }
  async handle(c) {
    if (!Object.hasOwn(titles, c.command)) fail("Unknown board game.");
    if (!c.isGroup || !/^\d+@g\.us$/.test(c.chat ?? ""))
      fail("Play this game in a WhatsApp group.");
    if (!validPlayer(c.actor))
      fail(
        "Your phone identity is not available yet. Try again after contacts sync.",
      );
    if (
      typeof c.requestId !== "string" ||
      !c.requestId.length ||
      c.requestId.length > 256
    )
      fail("Cannot identify this request. Send a fresh command.");
    const args = c.args ?? [],
      kind = c.command,
      prefix = c.prefix ?? "-";
    const action = (args[0] ?? "status").toLowerCase();
    if (action === "help") return this.help(kind, prefix);
    return this.db.transaction(async (tx) => {
      const key = keyFor(kind, c.chat),
        now = this.now();
      let game = await tx.get(key);
      const replay = game?.recent.find((r) => r.id === c.requestId);
      if (replay) return { text: replay.text, mentions: replay.mentions ?? [] };
      if (
        c.guard &&
        (!game ||
          c.guard[0] !== "bg" ||
          c.guard[1] !== game.id ||
          c.guard[2] !== game.revision)
      )
        fail(
          `These controls are out of date. Use ${prefix}${kind} status for the current board.`,
        );
      let expired = false;
      if (game && game.status !== "finished" && game.deadline <= now) {
        this.finish(
          game,
          game.status === "pending" ? "Challenge expired." : "Turn timed out.",
          game.status === "active" ? game.players[1 - game.turn] : null,
        );
        expired = true;
      }
      if (action === "challenge") {
        if (game && game.status !== "finished")
          fail(
            `A ${titles[kind].toLowerCase()} match is already pending or active here. Use ${prefix}${kind} status.`,
          );
        const opponent = await c.target?.();
        if (!validPlayer(opponent))
          fail("Mention another group member or reply to their message.");
        if (opponent === c.actor) fail("You cannot challenge yourself.");
        game = {
          id: randomBytes(8).toString("hex"),
          kind,
          players: [c.actor, opponent],
          status: "pending",
          turn: 0,
          revision: 0,
          deadline: now + 120_000,
          moves: [],
          cells:
            kind === "chess"
              ? null
              : Array(
                  kind === "connect4" ? connectWidth * connectHeight : 9,
                ).fill(null),
          drawOffer: null,
          winner: null,
          result: "",
          recent: game?.recent ?? [],
        };
      } else {
        if (!game) {
          if (action === "status") return this.help(kind, prefix);
          fail(
            `No ${titles[kind].toLowerCase()} match here. Use ${prefix}${kind} challenge @player.`,
          );
        }
        if (!expired && !["status", "moves", "choices"].includes(action)) {
          const player = game.players.indexOf(c.actor);
          if (player < 0) fail("Only the two players can change this match.");
          if (game.status === "finished")
            fail(
              `This match is finished. Use ${prefix}${kind} status or start a new challenge.`,
            );
          if (game.status === "pending") {
            if (action === "accept") {
              if (player !== 1)
                fail("Only the invited player can accept this challenge.");
              game.status = "active";
              game.deadline = now + turnTime(kind);
              game.revision++;
            } else if (["cancel", "decline"].includes(action)) {
              this.finish(
                game,
                player === 0 ? "Challenge cancelled." : "Challenge declined.",
              );
            } else
              fail(
                `Accept the challenge first, or use ${prefix}${kind} cancel.`,
              );
          } else if (["resign", "forfeit"].includes(action)) {
            this.finish(game, "Resigned.", game.players[1 - player]);
          } else if (action === "draw") {
            if (game.drawOffer === player)
              fail(
                "You have already offered a draw. The other player must accept or play on.",
              );
            if (game.drawOffer !== null)
              this.finish(game, "Draw by agreement.");
            else {
              game.drawOffer = player;
              game.revision++;
            }
          } else if (
            ["move", "mark"].includes(action) ||
            (kind === "connect4" && action === "drop")
          ) {
            if (game.turn !== player) fail("It is not your turn.");
            this.move(game, args[1]);
            game.drawOffer = null;
            game.revision++;
            if (game.status === "active") {
              game.turn = 1 - game.turn;
              game.deadline = now + turnTime(kind);
            }
          } else fail(`Unknown game action. Use ${prefix}${kind} help.`);
        }
      }
      const output = this.view(
        game,
        c,
        ["moves", "choices"].includes(action) ? (args[1] ?? "1") : null,
      );
      game.recent = game.recent.filter((r) => now - r.at <= 120_000);
      if (game.recent.length >= 128)
        fail("Too many recent game actions. Wait two minutes.");
      game.recent.push({
        id: c.requestId,
        at: now,
        text: receiptText(output.text),
        mentions: output.mentions,
      });
      tx.set(key, game);
      return {
        ...output,
        board: { kind: game.kind, cells: game.cells, moves: game.moves },
      };
    }, c.signal);
  }
  move(game, input) {
    game.lastMoveAt = this.now();
    if (game.kind === "connect4") {
      if (!/^[1-7]$/.test(input ?? "")) fail("Pick a column from 1 to 7.");
      const col = Number(input) - 1;
      let row = connectHeight - 1;
      while (row >= 0 && game.cells[row * connectWidth + col] !== null) row--;
      if (row < 0) fail("That column is full.");
      const cell = row * connectWidth + col;
      game.cells[cell] = game.turn;
      game.moves.push(col);
      const run = (dr, dc) => {
        let r = row + dr,
          c = col + dc,
          total = 0;
        while (
          r >= 0 &&
          r < connectHeight &&
          c >= 0 &&
          c < connectWidth &&
          game.cells[r * connectWidth + c] === game.turn
        ) {
          total++;
          r += dr;
          c += dc;
        }
        return total;
      };
      if (
        [
          [1, 0],
          [0, 1],
          [1, 1],
          [1, -1],
        ].some(([dr, dc]) => run(dr, dc) + run(-dr, -dc) >= 3)
      )
        this.finish(game, "Four in a row!", game.players[game.turn]);
      else if (game.cells.every((value) => value !== null))
        this.finish(game, "Draw: the board is full.");
      return;
    }
    if (game.kind === "chess") {
      const chess = chessPosition(game);
      if (
        typeof input !== "string" ||
        !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(input)
      )
        fail(
          "Use a coordinate move such as e2e4; add q, r, b or n for promotion, e.g. a7a8q.",
        );
      const move = input.toLowerCase();
      let played;
      try {
        played = chess.move({
          from: move.slice(0, 2),
          to: move.slice(2, 4),
          promotion: move[4],
        });
      } catch {
        fail(
          "Illegal chess move. Use chess moves for legal choices; promotion needs q, r, b or n.",
        );
      }
      game.moves.push(played.san);
      if (chess.isCheckmate())
        this.finish(game, "Checkmate!", game.players[game.turn]);
      else if (chess.isStalemate()) this.finish(game, "Draw by stalemate.");
      else if (chess.isInsufficientMaterial())
        this.finish(game, "Draw: insufficient material.");
      else if (chess.isThreefoldRepetition())
        this.finish(game, "Draw by threefold repetition.");
      else if (chess.isDrawByFiftyMoves())
        this.finish(game, "Draw by the fifty-move rule.");
      else if (game.moves.length >= 600)
        this.finish(game, "Draw: 600 half-move match limit.");
    } else {
      const value = input?.toLowerCase();
      if (!/^[abc][123]$|^[1-9]$/.test(value ?? ""))
        fail("Choose an empty square a1–c3 or 1–9 (top left to bottom right).");
      const i = /^[1-9]$/.test(value)
        ? Number(value) - 1
        : "abc".indexOf(value[0]) * 3 + Number(value[1]) - 1;
      if (game.cells[i] !== null) fail("That square is already taken.");
      game.cells[i] = game.turn;
      game.moves.push(i);
      if (
        LINES.some((line) =>
          line.every((cell) => game.cells[cell] === game.turn),
        )
      )
        this.finish(game, "Three in a row!", game.players[game.turn]);
      else if (game.cells.every((cell) => cell !== null))
        this.finish(game, "Draw: the board is full.");
    }
  }
  view(game, c, pageInput) {
    const kind = game.kind,
      prefix = c.prefix ?? "-";
    const button = (text, action) => ({ text, command: `${kind} ${action}` });
    const guard = ["bg", game.id, game.revision];
    const players = game.players
      .map((id, i) => `${pieces[kind][i]} ${tag(id)}`)
      .join("  vs  ");
    const result = { mentions: game.players, guard, buttons: [] };
    if (game.status === "pending")
      return {
        ...result,
        text: panel(
          [`⚔️ *${titles[kind].toUpperCase()} CHALLENGE*`, players],
          `⏳ ${tag(game.players[1])}, accept within 2 minutes.`,
        ),
        buttons: [
          button("Accept challenge", "accept"),
          button("Cancel / decline", "cancel"),
        ],
      };
    const chess = kind === "chess" ? chessPosition(game) : null;
    const textBoard = chess
      ? `\`\`\`\n${chess.ascii()}\n\`\`\``
      : kind === "connect4"
        ? [
            keycaps.join(""),
            ...Array.from({ length: connectHeight }, (_, r) =>
              game.cells
                .slice(r * connectWidth, (r + 1) * connectWidth)
                .map((v) => (v === null ? "⚪" : ["🔴", "🟡"][v]))
                .join(""),
            ),
          ].join("\n")
        : [
            "⬛" + keycaps.slice(0, 3).join(""),
            ...Array.from(
              { length: 3 },
              (_, r) =>
                ["🇦", "🇧", "🇨"][r] +
                game.cells
                  .slice(r * 3, r * 3 + 3)
                  .map((v) => (v === null ? "⬜" : ["❌", "⭕"][v]))
                  .join(""),
            ),
          ].join("\n");
    result.text = panel(
      [`${icons[kind]} *${titles[kind].toUpperCase()}*`, players],
      textBoard,
    );
    if (game.status === "finished")
      return {
        ...result,
        text: panel(
          result.text,
          [
            `🏁 *${game.result}*`,
            game.winner && `🏆 *Winner:* ${tag(game.winner)}`,
          ],
          tips(prefix, `${kind} challenge @player`),
        ),
        buttons: [button("How to play", "help")],
      };
    result.text = panel(result.text, [
      `🎯 *Turn:* ${pieces[kind][game.turn]} ${tag(game.players[game.turn])}${chess?.isCheck() ? " · ♚ *Check!*" : ""}`,
      `⏳ ${Math.max(1, Math.ceil((game.deadline - this.now()) / 1000))}s left · \`${prefix}${kind} ${moveHelp[kind]}\``,
    ]);
    if (game.drawOffer !== null)
      result.text += `\n🤝 ${tag(game.players[game.drawOffer])} offered a draw. Accept with \`${prefix}${kind} draw\`, or decline by moving.`;
    if (pageInput !== null || kind !== "chess") {
      const choices = chess
        ? chess.moves({ verbose: true }).map((m) => ({
            text: `${m.san} (${m.from}–${m.to})`,
            command: `${kind} move ${m.from}${m.to}${m.promotion ?? ""}`,
          }))
        : kind === "connect4"
          ? game.cells
              .slice(0, connectWidth)
              .flatMap((cell, i) =>
                cell === null
                  ? [button(`Drop in column ${i + 1}`, `drop ${i + 1}`)]
                  : [],
              )
          : game.cells.flatMap((cell, i) =>
              cell === null
                ? [button(`Mark ${square(i)}`, `mark ${square(i)}`)]
                : [],
            );
      const pageSize = kind === "chess" ? 7 : 9;
      const pages = Math.max(1, Math.ceil(choices.length / pageSize));
      const page =
        pageInput === null
          ? 1
          : /^\d{1,3}$/.test(pageInput)
            ? Number(pageInput)
            : 0;
      if (page < 1 || page > pages)
        fail(`Choose a move page from 1 to ${pages}.`);
      result.buttons = [
        ...(pages > 1
          ? [
              button("Previous", `moves ${page === 1 ? pages : page - 1}`),
              button("Next", `moves ${page === pages ? 1 : page + 1}`),
            ]
          : []),
        ...(kind === "chess"
          ? [button("Board", "status")]
          : [
              button(
                game.drawOffer !== null ? "Accept / offer draw" : "Offer draw",
                "draw",
              ),
              button("Resign", "resign"),
            ]),
      ];
      if (kind !== "chess" && choices.length <= 3) {
        result.quickChoices = true;
        result.buttons.unshift(...choices);
      } else if (choices.length) {
        result.listTitle = "Choose move";
        result.sections = [
          {
            title: `Legal moves · ${page}/${pages}`,
            rows: choices.slice((page - 1) * pageSize, page * pageSize),
          },
        ];
      }
    } else
      result.buttons = [
        button("Legal moves", "moves"),
        button(
          game.drawOffer !== null ? "Accept / offer draw" : "Offer draw",
          "draw",
        ),
        button("Resign", "resign"),
      ];
    return result;
  }
}
