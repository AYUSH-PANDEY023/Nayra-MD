import { renderBoard } from "../../src/games/board-image.js";

export default {
  name: "board-games",
  version: "1.0.0",
  commands: [
    {
      name: "chess",
      groupOnly: true,
      description:
        "Chess: challenge @player, accept, move e2e4, moves, status, draw, resign, cancel",
    },
    {
      name: "ttt",
      aliases: ["tictactoe"],
      groupOnly: true,
      description:
        "Tic-tac-toe: challenge @player, accept, mark a1, moves, status, forfeit",
    },
    {
      name: "connect4",
      groupOnly: true,
      aliases: ["c4"],
      description:
        "Connect Four: challenge @player, accept, drop 1–7, moves, status",
    },
    {
      name: "solitaire",
      aliases: ["patti", "patience"],
      description:
        "Solitaire: play with buttons in the chat, or get a game file for your browser",
    },
  ],
  async run(context) {
    if (context.command === "solitaire") {
      const { board, boardText, file, ...result } =
        await context.solitaireGame();
      if (file) return context.sendFile(file);
      if (!board) {
        if (!result.buttons?.length)
          return context.reply(result.text, { mentions: result.mentions });
        // Opening screens have a clip; answers during a game stay short.
        return context.show && result.public
          ? context.show("games", result.text, result)
          : context.interactive(result);
      }
      // Without its picture, the board is written out instead.
      const written = {
        ...result,
        text: result.text.replace(/\n\n|$/, () => `\n\n${boardText}\n\n`),
      };
      let image;
      try {
        const { renderSolitaire } =
          await import("../../src/games/solitaire-image.js");
        image = await renderSolitaire(board, { signal: context.signal });
      } catch (err) {
        context.signal.throwIfAborted();
        context.log.warn({ err }, "solitaire_render_failed");
        return context.interactive(written);
      }
      try {
        return await context.interactive({
          ...result,
          image,
          requireImage: true,
        });
      } catch (err) {
        context.signal.throwIfAborted();
        if (err.code === "OUTBOUND_LIMIT") throw err;
        context.log.warn({ err }, "solitaire_picture_failed");
        return context.interactive(written);
      }
    }
    const { board, ...result } = await context.boardGames();
    if (board && result.buttons?.length) {
      try {
        result.image = await renderBoard(board);
      } catch (err) {
        context.log.warn({ err }, "board_render_failed");
        context.signal.throwIfAborted();
      }
    }
    if (context.show && !result.image && /^\S+ \*/u.test(result.text)) {
      const { text, ...options } = result;
      return context.show("games", text, options);
    }
    if (result.buttons?.length || result.sections?.length)
      return context.interactive(result);
    return context.reply(result.text, { mentions: result.mentions });
  },
};
