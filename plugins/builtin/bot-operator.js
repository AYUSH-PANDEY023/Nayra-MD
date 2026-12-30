import { CommandError } from "../../src/core/moderation.js";
import { panel, row } from "../../src/economy/format.js";

export default {
  name: "bot-operator",
  commands: [
    {
      name: "listbots",
      aliases: ["bots"],
      moderatorOnly: true,
      description: "List the deployment's bot sessions in a private chat",
    },
    {
      name: "addbot",
      moderatorOnly: true,
      description: "Create a stopped bot session: addbot <name>",
    },
    {
      name: "startbot",
      moderatorOnly: true,
      description: "Start another bot session by name",
    },
    {
      name: "stopbot",
      moderatorOnly: true,
      description: "Stop another bot session by name",
    },
    {
      name: "removebot",
      aliases: ["retirebot"],
      moderatorOnly: true,
      description: "Retire a saved bot session without erasing its data",
    },
    {
      name: "switchbot",
      moderatorOnly: true,
      groupOnly: true,
      description: "Assign a responding session to this group",
    },
    {
      name: "unswitchbot",
      moderatorOnly: true,
      groupOnly: true,
      description: "Clear this group's responder assignment",
    },
    {
      name: "whosboss",
      groupOnly: true,
      description: "Check which bot is assigned to this group",
    },
  ],
  async run(ctx) {
    const { command, args, reply, prefix, isGroup } = ctx;
    const show = ctx.show ?? ((scene, words, options) => reply(words, options));
    if (command === "whosboss") {
      const selected = await ctx.assignedBot();
      return show(
        "shield",
        panel("🛰️ *WHO ANSWERS HERE*", [
          row("🤖", "Assigned bot", selected ?? "none"),
          !selected && row("💬", "This reply came from", ctx.sessionName),
        ]),
      );
    }
    if (command === "unswitchbot") {
      await ctx.botControl("clear-route");
      return reply("Group responder assignment cleared.");
    }
    if (command === "switchbot") {
      if (args.length !== 1)
        throw new CommandError(
          "Use " + prefix + "switchbot <connected session name>.",
        );
      const { session } = await ctx.botControl("route", args[0].toLowerCase());
      return reply("This group will use " + session + " for bot replies.");
    }
    if (isGroup)
      throw new CommandError("Manage bot sessions in a private chat.");
    if (command === "listbots") {
      const rows = await ctx.botControl("list");
      return show(
        "tools",
        panel(
          `🛰️ *BOT SESSIONS · ${rows.length}*`,
          rows
            .sort((a, b) => a.session.localeCompare(b.session, "en"))
            .map(
              (bot) =>
                `${bot.state === "connected" ? "🟢" : "⚪"} *${bot.session}*\n      _${bot.lifecycle} · ${bot.state}_`,
            ),
          `💡 \`${prefix}addbot <name>\` · \`${prefix}startbot <name>\` · \`${prefix}stopbot <name>\``,
        ),
      );
    }
    const retiring = command === "removebot";
    if (
      !args[0] ||
      (retiring
        ? args.length !== 2 || args[1] !== "confirm"
        : args.length !== 1)
    )
      throw new CommandError(
        "Use " +
          prefix +
          command +
          " <session name>" +
          (retiring ? " confirm" : "") +
          ".",
      );
    const action = retiring ? "retire" : command.slice(0, -3);
    const { session, lifecycle } = await ctx.botControl(
      action,
      args[0].toLowerCase(),
    );
    if (retiring)
      return reply(
        "Retired " +
          session +
          ". Add the same name to restore its saved configuration.",
      );
    if (action === "add")
      return reply("Created " + session + ". Open the dashboard to pair it.");
    return reply(session + " · " + lifecycle);
  },
};
