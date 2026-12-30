import { httpBytes, httpJson, twice } from "../../src/core/http.js";
import { logText } from "../../src/logger.js";

const palettes = {
  neon: ["#151332", "#8646cc", "#ffe17c"],
  fire: ["#36131d", "#ba3b24", "#ffd294"],
  ice: ["#092a51", "#147c97", "#d0f9ff"],
  gold: ["#25201b", "#977230", "#fff0b8"],
  silver: ["#18212d", "#506473", "#e9f2f6"],
  space: ["#10122e", "#27338b", "#dbe3ff"],
  cyber: ["#101e25", "#22786d", "#d7ff9b"],
  retro: ["#322047", "#b25873", "#ffdeb5"],
  forest: ["#102621", "#36704d", "#dcfbc4"],
  candy: ["#381b54", "#a2458e", "#ffe3ed"],
  sea: ["#0b2541", "#006f82", "#c6fff6"],
  holiday: ["#143329", "#8b293c", "#ffebbe"],
};
const alternate = {
  "3dchristmas": "holiday",
  "3dneon": "neon",
  "3dspace": "space",
  "3dstone": "silver",
  bear: "forest",
  blackpink: "candy",
  blood: "fire",
  bokeh: "retro",
  carbon: "silver",
  chocolate: "gold",
  christmas: "holiday",
  circuit: "cyber",
  cloud: "ice",
  deepsea: "sea",
  demon: "fire",
  dropwater: "sea",
  glitch: "cyber",
  glitch2: "retro",
  glitch3: "neon",
  graffiti: "retro",
  holographic: "candy",
  joker: "neon",
  lion: "gold",
  magma: "fire",
  matrix: "cyber",
  neondevil: "fire",
  neongreen: "cyber",
  neonlight: "neon",
  papercut: "silver",
  pencil: "silver",
  scifi: "space",
  sparklechristmas: "holiday",
  thunder: "neon",
  thunder2: "ice",
  transformer: "silver",
  wall: "silver",
  wolf: "forest",
  galaxy: "space",
  rainbow: "candy",
  hacker: "cyber",
  dragon: "fire",
  angel: "gold",
  devil: "fire",
  metal: "silver",
  wood: "forest",
  pixel: "retro",
  anime: "candy",
  gaming: "cyber",
  dark: "space",
  light: "ice",
  abstract: "candy",
};
const escapeXml = (text) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );

// A random car from the Hot Wheels wiki, with its photo.
async function randomCar(signal) {
  const { query } = await httpJson(
    `https://hotwheels.fandom.com/api.php?${new URLSearchParams({
      action: "query",
      format: "json",
      generator: "random",
      grnnamespace: "0",
      grnlimit: "12",
      prop: "pageimages|revisions|info",
      piprop: "thumbnail",
      pithumbsize: "900",
      rvprop: "content",
      rvslots: "main",
      inprop: "url",
    })}`,
    { signal, max: 8_000_000, timeout: 15_000 },
  );
  for (const page of Object.values(query?.pages ?? {})) {
    const content = page.revisions?.[0]?.slots?.main?.["*"] ?? "";
    // Pages about a car start with its fact box; the others are lists.
    const box = /\{\{\s*casting\s*\|([\s\S]*?)\n?\}\}/i.exec(content)?.[1];
    if (!box || !page.thumbnail?.source) continue;
    const fact = (name) => {
      const value = new RegExp(`(?:^|\\|)\\s*${name}\\s*=([^|]*)`, "i").exec(
        box.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1"),
      )?.[1];
      const text = logText(
        (value ?? "").replace(/<[^>]*>|'{2,}|\{\{|\}\}/g, " "),
        90,
      );
      return /[a-z\d]/i.test(text) ? text : "";
    };
    return {
      title: page.title,
      facts: ["years", "series", "number"].map(fact).filter(Boolean),
      designer: fact("designer"),
      image: page.thumbnail.source,
      link: page.fullurl,
    };
  }
  throw new Error("No Hot Wheels car found");
}

export default {
  name: "creative",
  commands: [
    {
      name: "logo",
      aliases: ["logomaker"],
      description:
        "Render original text art: logo <style> <title> | <tagline>. Shortcuts: neon, fire, ice, gold",
    },
    {
      name: "neon",
      listed: false,
      usage: "<title> | <optional tagline>",
      description: "Render a neon text logo",
    },
    {
      name: "fire",
      listed: false,
      usage: "<title> | <optional tagline>",
      description: "Render a warm fire text logo",
    },
    {
      name: "ice",
      listed: false,
      usage: "<title> | <optional tagline>",
      description: "Render an ice text logo",
    },
    {
      name: "gold",
      listed: false,
      usage: "<title> | <optional tagline>",
      description: "Render a gold text logo",
    },
    {
      name: "hotwheels",
      aliases: ["hw"],
      description: "Find a random Hot Wheels model",
    },
  ],
  async run({ command, args, prefix, signal, log, reply, sendFile }) {
    if (command === "hotwheels") {
      let caption, image;
      try {
        const car = await twice(() => randomCar(signal), signal);
        caption = [
          `🏎️ *${logText(car.title, 160)}*`,
          car.facts.join(" · "),
          car.designer && `✏️ Designed by ${car.designer}`,
          `🔗 ${car.link}`,
        ]
          .filter(Boolean)
          .join("\n");
        const raw = await httpBytes(car.image, {
          signal,
          hosts: ["static.wikia.nocookie.net"],
        });
        const { default: sharp } = await import("sharp");
        image = await sharp(raw, { limitInputPixels: 50_000_000 })
          .rotate()
          .resize(900, 900, { fit: "inside", withoutEnlargement: true })
          .flatten({ background: "#ffffff" })
          .jpeg()
          .toBuffer();
      } catch (err) {
        signal.throwIfAborted();
        log.warn({ err }, "hotwheels_lookup_failed");
      }
      if (image)
        return sendFile({
          type: "image",
          data: image,
          caption,
          mimetype: "image/jpeg",
        });
      return reply(
        caption ?? "The Hot Wheels catalog is unavailable. Try again shortly.",
      );
    }
    const style = command === "logo" ? args[0]?.toLowerCase() : command;
    const palette =
      palettes[style] ??
      (Object.hasOwn(alternate, style)
        ? palettes[alternate[style]]
        : undefined);
    const [main, subtitle = "", ...extra] = (
      command === "logo" ? args.slice(1) : args
    )
      .join(" ")
      .split("|")
      .map((value) => value.trim());
    if (
      !Array.isArray(palette) ||
      !main ||
      main.length > 36 ||
      subtitle.length > 60 ||
      extra.length ||
      /[\p{Cc}\p{Bidi_Control}]/u.test(main + subtitle)
    )
      return reply(
        `Use ${prefix}logo <style> <title up to 36 characters> | <optional tagline>\nStyles · ${Object.keys(palettes).join(", ")}`,
      );
    const [base, accent, text] = palette;
    const fontSize = Math.min(110, Math.floor(1_100 / [...main].length));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="920" height="460" viewBox="0 0 920 460"><defs><linearGradient id="bg" x2="100%" y2="100%"><stop stop-color="${base}"/><stop offset="1" stop-color="${accent}"/></linearGradient></defs><rect width="920" height="460" rx="24" fill="url(#bg)"/><path d="M0 386 455 112 920 25M0 435 486 155 920 72" fill="none" stroke="${text}" opacity=".11" stroke-width="3"/><rect x="36" y="36" width="848" height="388" rx="18" fill="none" stroke="${text}" opacity=".35"/><text x="460" y="${subtitle ? 232 : 251}" font-family="sans-serif" font-weight="bold" text-anchor="middle" font-size="${fontSize}" fill="${text}">${escapeXml(main)}</text>${subtitle ? `<text x="460" y="292" font-family="sans-serif" text-anchor="middle" font-size="21" fill="${text}">${escapeXml(subtitle)}</text>` : ""}</svg>`;
    const { default: sharp } = await import("sharp");
    const data = await sharp(Buffer.from(svg)).png().toBuffer();
    return sendFile({ type: "image", data, mimetype: "image/png" });
  },
};
