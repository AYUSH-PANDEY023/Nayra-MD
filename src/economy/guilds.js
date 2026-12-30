import { randomBytes } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { pickRow } from "../core/pick.js";
import { bar, medal, money, panel, row, tips } from "./format.js";

const xp = (n) => `${n.toLocaleString("en-US")} XP`;

export async function guildCommand(
  tx,
  player,
  { command, args, actor, prefix },
  debit,
) {
  const index = (await tx.get("guild-index")) ?? [];
  const id = args[0]?.toLowerCase();
  const ranking = [...index].sort(
    (a, b) => b.xp - a.xp || a.id.localeCompare(b.id),
  );
  if (command === "guildtop") {
    const leaders = ranking.slice(0, 10);
    return panel(
      "🏆 *GUILD RANKINGS*",
      leaders.length
        ? leaders.map(
            (guild, i) => `${medal(i)} *${guild.name}* · ${xp(guild.xp)}`,
          )
        : "_No guilds yet._",
      tips(prefix, "guildcreate <name>", "guildjoin <name>"),
    );
  }
  if (command === "guildcreate") {
    const name = args.join(" ").trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{2,31}$/u.test(name))
      throw new CommandError(
        `Use ${prefix}guildcreate <name between 3 and 32 characters>.`,
      );
    if (player.guild) throw new CommandError("Leave your current guild first.");
    if (index.length >= 256)
      throw new CommandError("The guild registry is full.");
    if (index.some((guild) => guild.name.toLowerCase() === name.toLowerCase()))
      throw new CommandError("That guild name is already taken.");
    let guildId;
    do {
      guildId = randomBytes(4).toString("hex");
    } while (index.some((guild) => guild.id === guildId));
    debit(player, 500);
    player.guild = guildId;
    tx.set("guild-index", [...index, { id: guildId, name, xp: 0 }]);
    tx.set(`guild:${guildId}`, { members: [actor] });
    return panel(
      ["🛡️ *GUILD FOUNDED*", `*${name}*`],
      [row("🏷️", "Cost", money(500)), row("👥", "Members", "1/50")],
      `📨 Invite friends: \`${prefix}guildjoin ${name}\``,
    );
  }
  // A guild is named by its name or its place in guildtop.
  const wanted =
    command === "guildjoin" || (command === "guildinfo" && id)
      ? args.join(" ")
      : undefined;
  const guild = wanted
    ? pickRow(
        index.map((row) => ({
          id: row.id,
          name: row.name,
          no: ranking.indexOf(row) + 1,
          row,
        })),
        wanted,
        (row) => row.name,
      )?.row
    : index.find((row) => row.id === player.guild);
  if (!guild && !wanted)
    throw new CommandError(
      `You're not in a guild. Join one with ${prefix}guildjoin <guild name>, or see ${prefix}guildtop.`,
    );
  if (!guild)
    throw new CommandError(
      `I couldn't find that guild. See ${prefix}guildtop for the names.`,
    );
  const key = `guild:${guild.id}`;
  const record = await tx.get(key);
  if (!record?.members?.length)
    throw new Error("Guild registry is inconsistent");
  if (command === "guildinfo") {
    const rank = ranking.indexOf(guild) + 1;
    return panel(
      ["🛡️ *GUILD*", `*${guild.name}*`],
      [
        row("👥", "Members", `${record.members.length}/50`),
        `      ${bar(record.members.length, 50)}`,
        row("✨", "Guild XP", xp(guild.xp)),
        row("🏆", "Rank", `#${rank} of ${index.length}`),
      ],
      player.guild === guild.id
        ? tips(prefix, "guilddonate <NCR>", "guildleave")
        : tips(prefix, `guildjoin ${guild.name}`),
    );
  }
  if (command === "guildjoin") {
    if (player.guild) throw new CommandError("Leave your current guild first.");
    if (record.members.length >= 50)
      throw new CommandError("That guild is full.");
    record.members.push(actor);
    player.guild = guild.id;
    tx.set(key, record);
    return panel(
      ["🛡️ *JOINED GUILD*", `*${guild.name}*`],
      row("👥", "Members", `${record.members.length}/50`),
      tips(prefix, "guildinfo", "guilddonate <NCR>"),
    );
  }
  if (!record.members.includes(actor))
    throw new Error("Guild membership is inconsistent");
  if (command === "guildleave") {
    record.members = record.members.filter((member) => member !== actor);
    delete player.guild;
    tx.set(key, record.members.length ? record : null);
    if (!record.members.length)
      tx.set(
        "guild-index",
        index.filter((row) => row.id !== guild.id),
      );
    return panel(
      ["👋 *LEFT GUILD*", `*${guild.name}*`],
      record.members.length
        ? row("👥", "Members left", `${record.members.length}/50`)
        : "_You were the last member, so the guild was dissolved._",
    );
  }
  const amount =
    /^[1-9]\d{0,5}$/.test(id ?? "") && args.length === 1 ? Number(id) : 0;
  if (!amount || amount > 100_000)
    throw new CommandError(`Use ${prefix}guilddonate <1–100000 NCR>.`);
  if (!Number.isSafeInteger(guild.xp + amount))
    throw new CommandError("Your guild has reached the XP limit.");
  debit(player, amount);
  guild.xp += amount;
  tx.set("guild-index", index);
  return panel(
    ["🛡️ *GUILD DONATION*", `*${guild.name}*`],
    [
      row("🪙", "Donated", money(amount)),
      row(
        "✨",
        "Guild XP",
        `${xp(guild.xp)} (+${amount.toLocaleString("en-US")})`,
      ),
      row("👛", "Your wallet", money(player.wallet)),
    ],
  );
}
