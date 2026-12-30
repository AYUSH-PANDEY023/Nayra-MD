import { httpBytes } from "../../src/core/http.js";

async function silhouette(sprite, reveal, signal) {
  const bytes = await httpBytes(
    "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/" +
      sprite +
      ".png",
    { signal, hosts: ["raw.githubusercontent.com"], max: 1_048_576 },
  );
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(bytes, { limitInputPixels: 1_000_000 })
    .resize(268, 268, { fit: "contain", background: "transparent" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (!reveal)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 5;
      data[i + 1] = 17;
      data[i + 2] = 35;
    }
  return sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .extend({ top: 38, bottom: 38, left: 62, right: 62, background: "#8ecae6" })
    .flatten({ background: "#8ecae6" })
    .jpeg({ quality: 88 })
    .toBuffer();
}

export default {
  name: "party-games",
  groupOnly: true,
  commands: [
    {
      name: "guesspokemon",
      aliases: ["gtp"],
      description: "Start a Pokémon silhouette round or guess the species",
    },
    {
      name: "groupquiz",
      aliases: ["startquiz"],
      description: "Run a multi-question group quiz: groupquiz start [rounds]",
    },
    {
      name: "quizanswer",
      aliases: ["answer"],
      description: "Answer this group's quiz question: quizanswer <1–4>",
    },
    {
      name: "quizforfeit",
      aliases: ["forfeitquiz"],
      description: "Finish your group quiz and see the scores",
    },
    {
      name: "groupmaze",
      description: "Join a multiplayer timed maze and vote on each path",
    },
    {
      name: "signalsurvival",
      description:
        "Race to answer timed signals in a multiplayer elimination game",
    },
  ],
  async run(ctx) {
    const { sprite, reveal, ...result } = await ctx.partyGames();
    const { text } = result;
    // A new round opens with a clip; its questions and turns stay quick.
    if (ctx.show && ctx.args?.[0]?.toLowerCase() === "start" && !sprite) {
      const { text: words, ...options } = result;
      return ctx.show(
        ctx.command === "groupquiz" ? "quiz" : "games",
        words,
        options,
      );
    }
    if (result.buttons?.length && ctx.interactive)
      return ctx.interactive(result);
    if (sprite) {
      let data;
      try {
        data = await silhouette(sprite, reveal, ctx.signal);
      } catch (err) {
        ctx.signal.throwIfAborted();
        ctx.log.warn({ err }, "pokemon_silhouette_art_failed");
      }
      if (data)
        return ctx.sendFile({
          type: "image",
          data,
          mimetype: "image/jpeg",
          caption: text,
        });
      if (!reveal) {
        const { lookup, TYPES } = await import("../../src/pokemon/catalog.js");
        const entry = lookup(String(sprite));
        return ctx.reply(
          text +
            "\nArt is unavailable. Hint: National Pokédex #" +
            sprite +
            (Array.isArray(entry.types)
              ? " · " +
                entry.types
                  .map((type) => TYPES[type])
                  .filter(Boolean)
                  .join("/")
              : ""),
        );
      }
    }
    return ctx.reply(text);
  },
};
