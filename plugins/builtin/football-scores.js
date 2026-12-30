import { worldCup } from "../../src/economy/football.js";

export default {
  name: "football-scores",
  commands: [
    {
      name: "worldcup",
      aliases: ["wc2026", "fifawc"],
      description: "Show FIFA World Cup 2026 groups and teams",
    },
    { name: "wcgroup", description: "Show World Cup group standings A–L" },
    {
      name: "wcteam",
      description: "Find a World Cup team by name or FIFA code",
    },
    {
      name: "wcmatch",
      description: "World Cup results for a day: wcmatch <today or YYYYMMDD>",
    },
    { name: "bundesliga", description: "Show Bundesliga fixtures and scores" },
  ],
  async run(context) {
    return worldCup(context);
  },
};
