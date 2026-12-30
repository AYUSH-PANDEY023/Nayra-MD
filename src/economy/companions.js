import { randomInt } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { bar, money, panel, row, tips } from "./format.js";

const hearts = (n) =>
  `${"❤️".repeat(Math.round(n / 20))}${"🤍".repeat(5 - Math.round(n / 20))}`;
const phases = { met: "Just met", dating: "Dating 💕", married: "Married 💍" };

const characters = [
  { name: "Mira", interest: "mapping mountain trails" },
  { name: "Rowan", interest: "restoring old radios" },
  { name: "Jules", interest: "stargazing" },
  { name: "Avery", interest: "growing rare herbs" },
  { name: "Sana", interest: "painting coastal towns" },
  { name: "Nico", interest: "collecting vinyl records" },
];

export const companionCommands = new Set([
  "adopt",
  "companion",
  "feedpet",
  "playpet",
  "haigusha",
  "dating",
  "dateactivity",
  "relationstatus",
  "marry",
  "breakup",
  "divorce",
  "lovestory",
]);

export function companionCommand(
  player,
  { command, args, prefix, now },
  debit,
) {
  if (command === "adopt") {
    const name = args.join(" ").trim();
    if (player.companion)
      throw new CommandError("You already have a pet companion.");
    if (!/^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u.test(name))
      throw new CommandError(
        `Use ${prefix}adopt <pet name> to adopt for 500 NCR.`,
      );
    debit(player, 500);
    player.companion = { name, bond: 0, fed: 0, played: 0, adopted: now };
    return panel(
      ["🐾 *NEW COMPANION*", `Say hello to *${name}*!`],
      [row("🏷️", "Adoption fee", money(500)), row("💞", "Bond", "0/100")],
      tips(prefix, "feedpet", "playpet", "companion"),
    );
  }
  if (["companion", "feedpet", "playpet"].includes(command)) {
    const pet = player.companion;
    if (!pet)
      throw new CommandError(`Adopt a pet first with ${prefix}adopt <name>.`);
    if (command === "companion") {
      const fed = pet.fed || pet.adopted;
      const hunger = Math.min(100, Math.floor((now - fed) / (20 * 60_000)));
      return panel(
        ["🐾 *COMPANION*", `*${pet.name}*`],
        [
          row("💞", "Bond", `${pet.bond}/100`),
          `      ${bar(pet.bond, 100)}`,
          row(
            "🍖",
            "Hunger",
            `${hunger}%${hunger >= 75 ? " · hungry! 🥺" : ""}`,
          ),
          `      ${bar(hunger, 100)}`,
        ],
        tips(prefix, "feedpet", "playpet"),
      );
    }
    const feeding = command === "feedpet";
    const field = feeding ? "fed" : "played";
    if (pet[field] + 60 * 60_000 > now)
      throw new CommandError(
        "Wait an hour between activities of the same kind.",
      );
    if (feeding) debit(player, 50);
    pet[field] = now;
    pet.bond = Math.min(100, pet.bond + 5);
    return panel(
      `${feeding ? "🍖" : "🎾"} *${pet.name.toUpperCase()} ${feeding ? "ATE" : "PLAYED"}*`,
      [
        `_${pet.name} ${feeding ? "enjoyed the meal" : "had fun playing"}._`,
        row("💞", "Bond", `${pet.bond}/100 (+5)`),
        `      ${bar(pet.bond, 100)}`,
        feeding && row("🏷️", "Food", money(50)),
      ],
      "_Each activity can be repeated after an hour._",
    );
  }
  const relation = player.relationship;
  if (command === "haigusha") {
    if (relation && relation.phase !== "met")
      throw new CommandError(
        "Your character already has an active relationship.",
      );
    if ((relation?.met ?? 0) + 12 * 60 * 60_000 > now)
      throw new CommandError("Meet a new character after twelve hours.");
    const character = randomInt(characters.length);
    player.relationship = { character, met: now, phase: "met", hearts: 0 };
    return panel(
      ["💌 *A NEW STORY*", `Meet *${characters[character].name}*`],
      `_An original fictional character who enjoys ${characters[character].interest}._`,
      tips(prefix, "dating", "relationstatus"),
    );
  }
  if (!relation)
    throw new CommandError(
      `Meet a fictional character with ${prefix}haigusha first.`,
    );
  const { name, interest } = characters[relation.character];
  if (command === "relationstatus" || command === "lovestory") {
    return panel(
      [
        "💌 *YOUR STORY*",
        `*${name}* · ${phases[relation.phase] ?? relation.phase}`,
      ],
      [
        `_${relation.phase === "met" ? `You met through a shared interest in ${interest}.` : `Your story started with ${interest}.`}_`,
        row("💞", "Bond", `${relation.hearts}/100`),
        `      ${hearts(relation.hearts)}`,
      ],
      relation.phase === "met"
        ? tips(prefix, "dating")
        : relation.phase === "dating"
          ? tips(prefix, "dateactivity walk|coffee|picnic", "marry")
          : null,
    );
  }
  if (command === "dating") {
    if (relation.phase !== "met")
      throw new CommandError("This relationship is already active.");
    relation.phase = "dating";
    relation.hearts = 10;
    return panel(
      ["💕 *NOW DATING*", `*${name}*`],
      [row("💞", "Bond", "10/100"), `      ${hearts(10)}`],
      tips(
        prefix,
        "dateactivity walk",
        "dateactivity coffee",
        "dateactivity picnic",
      ),
    );
  }
  if (command === "dateactivity") {
    const activity = args[0]?.toLowerCase();
    if (
      relation.phase === "met" ||
      !["walk", "coffee", "picnic"].includes(activity) ||
      args.length !== 1
    )
      throw new CommandError(
        `After dating, use ${prefix}dateactivity walk|coffee|picnic.`,
      );
    if ((relation.activityAt ?? 0) + 2 * 60 * 60_000 > now)
      throw new CommandError("Plan another activity in two hours.");
    relation.activityAt = now;
    relation.hearts = Math.min(100, relation.hearts + 10);
    return panel(
      `${{ walk: "🌳", coffee: "☕", picnic: "🧺" }[activity]} *DATE · ${activity.toUpperCase()}*`,
      [
        `_You and ${name} enjoyed ${activity === "coffee" ? "coffee" : `a ${activity}`}._`,
        row("💞", "Bond", `${relation.hearts}/100 (+10)`),
        `      ${hearts(relation.hearts)}`,
      ],
      relation.hearts >= 60
        ? tips(prefix, "marry")
        : "_Reach a bond of 60 to propose. Plan the next date in two hours._",
    );
  }
  if (command === "marry") {
    if (relation.phase !== "dating" || relation.hearts < 60)
      throw new CommandError(
        "Spend time together and reach a bond of 60 before proposing.",
      );
    relation.phase = "married";
    return panel(
      ["💍 *JUST MARRIED*", `You and *${name}*`],
      [
        `      ${hearts(relation.hearts)}`,
        "_A happy chapter in your fictional story._",
      ],
    );
  }
  if (relation.phase !== (command === "divorce" ? "married" : "dating"))
    throw new CommandError(
      command === "divorce"
        ? `You're not married. See ${prefix}relationstatus.`
        : `You're not dating anyone yet. See ${prefix}relationstatus.`,
    );
  if (args[0] !== "confirm" || args.length !== 1)
    return panel(
      "💔 *END YOUR STORY?*",
      `_This ends your story with ${name}._`,
      tips(prefix, `${command} confirm`),
    );
  delete player.relationship;
  return panel("💔 *STORY ENDED*", `_Your story with ${name} has ended._`);
}
