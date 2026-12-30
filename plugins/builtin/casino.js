// NCR casino games: coinflip, slots, roulette, poker, scratchcards, the
// group lottery and football bets.
// Split out of the economy plugin; commands still run through the shared
// economy game (runEconomy), so balances and progress are unchanged.
import { runEconomy } from "./economy.js";

export default {
  name: "casino",
  version: "1.0.0",
  commands: [
    {
      name: "coinflip",
      aliases: ["cf"],
      description:
        "House: coinflip <bet> <heads|tails>; PvP: coinflip challenge <bet> @player, accept or cancel",
    },
    {
      name: "gamble",
      aliases: ["gmb"],
      description: "Left/right NCR game: gamble <bet> <left|right>; 2× payout",
    },
    {
      name: "slot",
      aliases: ["slots", "bet"],
      description: "Three-reel NCR game: slot <bet>; triple 12×, pair 1×",
    },
    {
      name: "roulette",
      aliases: ["wheel"],
      description: "roulette <bet> <red|black|even|odd|0–36>",
    },
    {
      name: "casinotop",
      aliases: ["ctop", "clb", "casinolb"],
      description: "Top ten net casino profits, including lost stakes",
    },
    {
      name: "poker",
      aliases: ["ph", "pokerhand"],
      description:
        "Saved five-card poker vs house: poker <bet>; reveal or finish with the current controls",
    },
    {
      name: "scratchcard",
      aliases: ["scratch"],
      description:
        "scratchcard buy costs 500 NCR; scratchcard rules shows exact odds",
    },
    {
      name: "lottery",
      groupOnly: true,
      description:
        "Group lottery: start, buy <1–10>, status, tickets [page], result, proof [last]",
    },
    {
      name: "claimrewards",
      aliases: ["eclaim"],
      description:
        "Collect saved lottery/poker rewards after making wallet space",
    },
    {
      name: "casinostats",
      aliases: ["cstats"],
      description:
        "Completed casino wins, ties, losses, wagers, returns and per-game net profit",
    },
    {
      name: "football",
      aliases: ["footy", "fl", "fbet"],
      description: "Browse football fixtures and wager game NCR before kickoff",
    },
  ],
  async run(context) {
    return runEconomy(context);
  },
};
