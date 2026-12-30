// Quizzes, detective cases and puzzle games that pay NCR.
// Split out of the economy plugin; commands still run through the shared
// economy game (runEconomy), so balances and progress are unchanged.
import { runEconomy } from "./economy.js";

export default {
  name: "puzzles",
  version: "1.0.0",
  commands: [
    {
      name: "quiz",
      aliases: ["trivia"],
      description: "Start a quick quiz and earn NCR for a correct answer",
    },
    { name: "quiztop", description: "Rank players by quiz wins" },
    {
      name: "thiefhunt",
      groupOnly: true,
      description: "Solve a shared thief case using clues",
    },
    {
      name: "murdercase",
      aliases: ["detective"],
      groupOnly: true,
      description: "Solve a fictional detective case together",
    },
    {
      name: "guess",
      groupOnly: true,
      description: "Choose a suspect in this group’s open case",
    },
    {
      name: "jackpotrace",
      aliases: ["jrace"],
      groupOnly: true,
      description: "Race to solve a puzzle for a pooled NCR prize",
    },
    {
      name: "squid",
      groupOnly: true,
      description: "Join a free group signal puzzle race",
    },
    {
      name: "ms",
      aliases: ["minesweeper"],
      description: "Play Minesweeper: reveal or flag squares",
    },
    { name: "maze", description: "Find the exit in a saved maze" },
    {
      name: "reveal",
      usage: "<square, e.g. B3>",
      see: "ms",
      description: "Reveal a square in your Minesweeper game",
    },
    { name: "glassbridge", description: "Cross a five-step bridge puzzle" },
    {
      name: "memorygame",
      description: "Find the matching pairs in a memory puzzle",
    },
  ],
  async run(context) {
    return runEconomy(context);
  },
};
