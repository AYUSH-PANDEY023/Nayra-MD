import { CommandError } from "../../src/core/moderation.js";

export default {
  name: "player",
  commands: [
    {
      name: "login",
      requires: ["@playerPortalUrl"],
      description:
        "Open your Player Desk or confirm the code shown in the browser",
    },
  ],
  async run(ctx) {
    if (ctx.args.length > 1)
      throw new CommandError("Use login or login <browser code>.");
    const result = await ctx.playerLogin(ctx.args[0]);
    return result.buttons ? ctx.interactive(result) : ctx.reply(result.text);
  },
};
