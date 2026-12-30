import { httpBytes, httpJson } from "../../src/core/http.js";

const REACTIONS = {
  bite: ["bites", "wants to bite someone"],
  blush: ["blushes at", "is blushing"],
  bonk: ["bonks", "bonks themselves"],
  bully: ["teases", "is teasing"],
  cringe: ["cringes at", "is cringing"],
  cry: ["cries in front of", "is crying"],
  cuddle: ["cuddles", "wants cuddles"],
  dance: ["dances with", "is dancing"],
  facepalm: ["facepalms at", "facepalms"],
  feed: ["feeds", "is hungry"],
  glomp: ["glomps", "wants a big hug"],
  handhold: ["holds hands with", "wants to hold hands"],
  happy: ["is happy with", "is happy"],
  highfive: ["high-fives", "wants a high five"],
  hug: ["hugs", "needs a hug"],
  kiss: ["kisses", "blows a kiss"],
  boot: ["boots", "boots the air"],
  kill: ["defeats", "dramatically falls over"],
  laugh: ["laughs at", "is laughing"],
  lick: ["licks", "sticks their tongue out"],
  nom: ["noms on", "is eating"],
  pat: ["pats", "wants head pats"],
  peck: ["gives a peck to", "wants a peck"],
  poke: ["pokes", "pokes around"],
  punch: ["punches", "punches the air"],
  slap: ["slaps", "slaps themselves"],
  smile: ["smiles at", "is smiling"],
  smug: ["looks smug at", "looks smug"],
  thumbsup: ["gives a thumbs up to", "gives a thumbs up"],
  tickle: ["tickles", "is ticklish"],
  wave: ["waves at", "waves"],
  wink: ["winks at", "winks"],
  yeet: ["yeets", "yeets themselves"],
  bored: ["looks bored with", "is bored"],
  think: ["thinks about", "is thinking"],
  confused: ["looks confused by", "is confused"],
  shocked: ["is shocked by", "looks shocked"],
  shrug: ["shrugs at", "shrugs"],
  stare: ["stares at", "stares into the distance"],
  yawn: ["yawns near", "yawns"],
  angry: ["frowns at", "is frowning"],
  pout: ["pouts at", "pouts"],
  salute: ["salutes", "salutes"],
  run: ["runs alongside", "runs"],
  clap: ["applauds", "claps"],
  nod: ["nods to", "nods"],
  nope: ["shakes their head at", "shakes their head"],
  handshake: ["shakes hands with", "offers a handshake"],
};

async function reactionGif(command, signal) {
  const kind =
    {
      bully: "baka",
      cringe: "shocked",
      boot: "kick",
      glomp: "hug",
      kill: "bonk",
      lick: "bleh",
    }[command] ?? command;
  const result = await httpJson(`https://nekos.best/api/v2/${kind}`, {
    signal,
    max: 24_576,
  });
  const data = await httpBytes(result.results?.[0]?.url, {
    signal,
    hosts: ["nekos.best"],
  });
  if (!/^GIF8[79]a$/.test(data.toString("ascii", 0, 6)))
    throw new Error("Invalid reaction animation");
  return data;
}

async function animatedSticker(gif) {
  const { default: sharp } = await import("sharp");
  let output;
  for (const [quality, size] of [
    [60, 512],
    [45, 384],
    [35, 320],
  ]) {
    output = await sharp(gif, { animated: true, limitInputPixels: 50_000_000 })
      .resize(size, size, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .webp({ quality, effort: 4, loop: 0 })
      .toBuffer();
    if (output.length <= 500_000) return output;
  }
  throw new Error("Reaction exceeds the sticker size limit");
}

const tag = (jid) => `@${jid.split("@")[0]}`;

export default {
  name: "reactions",
  version: "1.0.0",
  description: "Anime reaction sticker: mention or reply to someone",
  commands: [
    { name: "bite", listed: false },
    { name: "blush", listed: false },
    { name: "bonk", listed: false },
    { name: "bully", listed: false },
    { name: "cringe", listed: false },
    { name: "cry", listed: false },
    { name: "cuddle", listed: false },
    { name: "dance", listed: false },
    { name: "facepalm", listed: false },
    { name: "feed", listed: false },
    { name: "glomp", listed: false },
    { name: "handhold", listed: false },
    { name: "happy", listed: false },
    { name: "highfive", listed: false },
    { name: "hug", listed: false },
    { name: "kiss", listed: false },
    { name: "kill", listed: false },
    { name: "laugh", listed: false },
    { name: "lick", listed: false },
    { name: "nom", listed: false },
    { name: "pat", listed: false },
    { name: "peck", listed: false },
    { name: "poke", listed: false },
    { name: "punch", listed: false },
    { name: "slap", listed: false },
    { name: "smile", listed: false },
    { name: "smug", listed: false },
    { name: "thumbsup", listed: false },
    { name: "tickle", listed: false },
    { name: "wave", listed: false },
    { name: "wink", listed: false },
    { name: "yeet", listed: false },
    {
      name: "animegif",
      aliases: ["reaction"],
      description:
        "Anime reaction stickers: hug, pat, slap, kiss, dance and 27 more. Use -hug @someone, or animegif <action>",
    },
  ],
  async run({
    command,
    args = [],
    prefix = "-",
    sender,
    mentions,
    quoted,
    reply,
    sendFile,
    signal,
    log,
  }) {
    signal.throwIfAborted();
    if (command === "animegif") {
      command = args[0]?.toLowerCase();
      if (command === "kick") command = "boot";
      if (!Object.hasOwn(REACTIONS, command) || args.length !== 1)
        return reply(
          `Use ${prefix}animegif <action>\n${Object.keys(REACTIONS).join(", ")}`,
        );
    }
    const [toward, alone] = REACTIONS[command];
    const target = mentions[0] ?? quoted?.sender ?? null;
    const others = target && target !== sender;
    let data;
    try {
      data = await animatedSticker(await reactionGif(command, signal));
    } catch (error) {
      signal.throwIfAborted();
      log.warn({ err: error, command }, "reaction_failed");
      return reply("Reactions are unavailable right now. Try again later.");
    }
    await reply(
      others
        ? `*${tag(sender)}* ${toward} *${tag(target)}*`
        : `*${tag(sender)}* ${alone}`,
      { mentions: others ? [sender, target] : [sender] },
    );
    return sendFile({ type: "sticker", data, mimetype: "image/webp" });
  },
};
