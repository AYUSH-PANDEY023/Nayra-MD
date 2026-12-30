import { httpBytes, httpJson } from "../../src/core/http.js";
import { CommandError } from "../../src/core/moderation.js";
import { logText } from "../../src/logger.js";
import { animeNews } from "../../src/core/news.js";
import { artwork, card } from "../../src/core/pictures.js";
import { plainMath } from "../../src/core/plain-math.js";
import {
  languageCode,
  languageName,
  translateText,
} from "../../src/core/translate.js";
import { researchSearch, scrapeSearch } from "../../src/core/web-search.js";

const clean = (value, max = 140) =>
  logText(
    String(value ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\[([^\]]+)\]/g, "$1"),
    max,
  );
function urlFor(base, values) {
  const url = new URL(base);
  url.search = new URLSearchParams(values);
  return url.href;
}
function env(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new CommandError("This command isn't set up on this bot.");
  return value;
}

// "en|hi|Hello", "hindi Hello" or a language in reply to a message.
async function translate(text, quoted, signal, prefix = "-") {
  const [first, second, ...rest] = text.split("|");
  let from = "auto",
    to,
    phrase;
  if (rest.length) {
    from = languageCode(first);
    to = languageCode(second);
    phrase = rest.join("|");
  } else {
    const [, word, after] = /^(?:to\s+)?(\S+)\s*([\s\S]*)$/i.exec(text) ?? [];
    to = languageCode(word);
    phrase = after || quoted;
  }
  phrase = phrase?.trim();
  if (!from || !to || !phrase || phrase.length > 1000 || from === to)
    throw new CommandError(
      `Use ${prefix}translate hindi Hello, or reply to a message with ${prefix}translate hindi. You can also name both languages: ${prefix}translate en|hi|Hello. The text can be up to 1,000 characters. To trade cards, use ${prefix}tradecard.`,
    );
  const result = await translateText(phrase, from, to, signal);
  return {
    text: `🌐 *TRANSLATION*\n_${languageName(result.source)} → ${languageName(to)}_\n\n💬 ${clean(phrase, 1000)}\n➡️ *${clean(result.text, 2000)}*\n\n_Google Translate_`,
  };
}

const coinIds = {
  btc: "bitcoin",
  eth: "ethereum",
  sol: "solana",
  doge: "dogecoin",
  usdt: "tether",
  xrp: "ripple",
  bnb: "binancecoin",
  ada: "cardano",
};
async function crypto(args, { signal, log }) {
  const [input, target, quantity = "1"] = args.map((value) =>
    value.toLowerCase(),
  );
  const amount = Number(quantity);
  if (
    !/^[a-z0-9-]{1,60}$/.test(input ?? "") ||
    !/^[a-z]{3}$/.test(target ?? "") ||
    !/^\d{1,9}(?:\.\d{1,8})?$/.test(quantity) ||
    amount <= 0 ||
    args.length > 3
  )
    throw new CommandError(
      "Use crypto <coin ID or common ticker> <currency> [amount], for example crypto btc usd 0.25.",
    );
  const coin = Object.hasOwn(coinIds, input) ? coinIds[input] : input;
  const rows = await httpJson(
    urlFor("https://api.coingecko.com/api/v3/coins/markets", {
      ids: coin,
      vs_currency: target,
    }),
    {
      signal,
      max: 24_576,
      // The public API works without a key; a demo key raises the limits.
      headers: process.env.COINGECKO_DEMO_API_KEY?.trim()
        ? { "x-cg-demo-api-key": process.env.COINGECKO_DEMO_API_KEY.trim() }
        : {},
    },
  ).catch((err) => {
    // CoinGecko's answer to a currency it doesn't quote in.
    if (err.status === 400) return [];
    throw err;
  });
  const row = Array.isArray(rows) ? rows[0] : undefined;
  const price = row?.current_price;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(amount * price))
    throw new CommandError("CoinGecko has no quote for that pair.");
  const name = clean(row.name || coin, 60);
  const worth =
    new Intl.NumberFormat("en", { maximumSignificantDigits: 10 }).format(
      amount * price,
    ) +
    " " +
    target.toUpperCase();
  const change = row.price_change_percentage_24h;
  const image = await card(
    "coinCard",
    [
      {
        name: amount + " " + name,
        price: worth,
        change,
        logo: await artwork(row.image, { signal, log, raw: true }),
      },
    ],
    { signal, log },
  );
  return {
    text:
      "🪙 *" +
      amount +
      " " +
      name +
      "* ≈ *" +
      worth +
      "*" +
      (Number.isFinite(change)
        ? "\n" +
          (change >= 0 ? "📈 +" : "📉 −") +
          Math.abs(change).toFixed(2) +
          "% in 24 hours"
        : "") +
      "\n_Indicative quote · CoinGecko_",
    image,
  };
}

async function sourceSearch(text, command, signal) {
  if (!text || text.length > 160)
    throw new CommandError("Enter a search term of up to 160 characters.");
  if (command !== "brainly") return urbanDictionary(text, signal);
  const { results } = await scrapeSearch("site:brainly.com " + text, {
    signal,
    count: 4,
  });
  if (results.length)
    return {
      text: `📚 *BRAINLY*\n_${clean(text)}_\n\n${results
        .map(
          (row, i) =>
            `*${i + 1}. ${clean(plainMath(row.title))}*\n🔗 ${row.url.slice(0, 400)}`,
        )
        .join("\n\n")}`,
    };
  // Asked for Brainly pages, the AI makes up links, so it answers instead.
  const notes = await researchSearch(
    text,
    signal,
    `${text}\n\nAnswer like a helpful classmate, in a few short steps. Leave out all links.`,
  );
  return notes
    ? {
        text: `📚 *BRAINLY*\n_I couldn't open a Brainly page for this, so here's an answer from the web._\n\n${notes.slice(0, 3400)}`,
      }
    : "No results found on brainly.com.";
}

async function urbanDictionary(term, signal) {
  const result = await httpJson(
    urlFor("https://api.urbandictionary.com/v0/define", { term }),
    { signal, max: 524_288 },
  );
  const entries = (Array.isArray(result.list) ? result.list : [])
    .filter(
      (row) =>
        typeof row?.definition === "string" &&
        /^https:\/\/(?:www\.)?urbandictionary\.com\//.test(row.permalink ?? ""),
    )
    .sort((a, b) => (b.thumbs_up ?? 0) - (a.thumbs_up ?? 0))
    .slice(0, 3);
  return entries.length
    ? {
        text: `📖 *URBAN DICTIONARY*\n\n${entries
          .map(
            (row, i) =>
              `*${i + 1}. ${clean(row.word, 80)}*\n${clean(row.definition, 400)}${row.example ? `\n_“${clean(row.example, 200)}”_` : ""}\n${row.thumbs_up ? `👍 ${row.thumbs_up.toLocaleString("en-US")} · ` : ""}🔗 ${row.permalink.slice(0, 300)}`,
          )
          .join("\n\n")}`,
      }
    : "No results found on urbandictionary.com.";
}

async function techNews(signal) {
  const base = "https://hacker-news.firebaseio.com/v0/";
  const ids = await httpJson(base + "topstories.json", { signal, max: 65_536 });
  if (!Array.isArray(ids))
    throw new CommandError("No headlines are available.");
  const articles = await Promise.all(
    ids
      .slice(0, 5)
      .filter(Number.isSafeInteger)
      .map((id) =>
        httpJson(base + "item/" + id + ".json", { signal, max: 55_296 }),
      ),
  );
  const headlines = articles
    .filter((row) => row?.title && Number.isSafeInteger(row.id))
    .map(
      (row, i) =>
        `*${i + 1}. ${clean(row.title)}*${row.score > 0 ? `\n⬆️ ${row.score} points · 💬 ${row.descendants ?? 0} comments` : ""}\n🔗 https://news.ycombinator.com/item?id=${row.id}`,
    );
  return headlines.length
    ? { text: `📰 *TECH NEWS*\n_Hacker News_\n\n${headlines.join("\n\n")}` }
    : "No headlines are available.";
}

async function subreddit(text, signal) {
  const name = text.replace(/^r\//i, "");
  if (!/^[a-z0-9_]{2,21}$/i.test(name))
    throw new CommandError("Use subreddit <name>.");
  const rows = await httpJson(
    "https://oauth.reddit.com/r/" + name + "/hot?limit=12&raw_json=1",
    {
      signal,
      max: 419_430,
      headers: { Authorization: "Bearer " + env("REDDIT_ACCESS_TOKEN") },
    },
  );
  const posts = (rows.data?.children ?? [])
    .map((row) => row.data)
    .filter(
      (row) =>
        !row?.over_18 &&
        /^\/r\/[a-z0-9_]+\/comments\/[a-z0-9]+(?:\/[a-z0-9_%.-]+)?\/?$/i.test(
          row?.permalink,
        ),
    )
    .slice(0, 5);
  return posts.length
    ? {
        text: `👽 *R/${name.toUpperCase()}*\n\n${posts
          .map(
            (row, i) =>
              `*${i + 1}. ${clean(row.title)}*\n🔗 https://www.reddit.com${row.permalink}`,
          )
          .join("\n\n")}`,
      }
    : "No general-audience posts were returned.";
}

async function telegram(ctx) {
  const [, name, index = "1"] =
    /^(?:https:\/\/t\.me\/addstickers\/)?([a-z0-9_]{1,64})(?: +([1-9]\d{0,2}))?$/i.exec(
      ctx.text,
    ) ?? [];
  if (!name)
    throw new CommandError(
      "Use telesticker <Telegram sticker set link or name> [item number].",
    );
  const token = env("TELEGRAM_STICKER_BOT_TOKEN");
  if (!/^\d{4,20}:[a-zA-Z0-9_-]{15,128}$/.test(token))
    throw new CommandError("The Telegram sticker token is invalid.");
  const base = "https://api.telegram.org/bot" + token + "/";
  const pair = await httpJson(urlFor(base + "getStickerSet", { name }), {
    signal: ctx.signal,
    max: 524_288,
  });
  const sticker = pair.result?.stickers?.[Number(index) - 1];
  if (!sticker) throw new CommandError("That sticker item was not found.");
  if (sticker.is_animated)
    throw new CommandError(
      "This item uses Telegram's TGS vector animation. Choose a static or video item.",
    );
  const result = await httpJson(
    urlFor(base + "getFile", { file_id: sticker.file_id }),
    { signal: ctx.signal, max: 24_576 },
  );
  const path = result.result?.file_path;
  if (!/^stickers\/[a-z0-9_.-]+\.(?:webp|webm)$/i.test(path ?? ""))
    throw new CommandError(
      "Telegram did not return a compatible sticker file.",
    );
  const data = await httpBytes(
    "https://api.telegram.org/file/bot" + token + "/" + path,
    { signal: ctx.signal, max: 4_194_304 },
  );
  const { default: convert } = await import("./file-convert.js");
  return convert.run({
    ...ctx,
    command: "sticker",
    args: [],
    text: "",
    rawText: "",
    media: async () => ({
      kind: sticker.is_video ? "video" : "image",
      mimetype: sticker.is_video ? "video/webm" : "image/webp",
      size: data.length,
      data,
    }),
  });
}

// The clip for a result that has no picture of its own.
const SCENES = {
  translate: "globe",
  crypto: "economy",
  brainly: "search",
  urbandictionary: "search",
  subreddit: "group",
  technews: "globe",
};

export default {
  name: "legacy-tools",
  commands: [
    {
      name: "translate",
      aliases: ["translation", "tr"],
      quoteInput: true,
      description:
        "Translate text, or a message you reply to: translate hindi Hello",
    },
    {
      name: "crypto",
      usage: "<coin> <currency> [amount], e.g. btc usd 0.5",
      aliases: ["cr"],
      description: "Get a CoinGecko crypto quote: crypto btc usd [amount]",
    },
    {
      name: "brainly",
      usage: "<question>",
      aliases: ["br"],
      description: "Find Brainly pages for a study question",
    },
    {
      name: "urbandictionary",
      usage: "<word or phrase>",
      aliases: ["ud"],
      description: "Find Urban Dictionary entries for a slang term",
    },
    {
      name: "subreddit",
      requires: ["REDDIT_ACCESS_TOKEN"],
      aliases: ["reddit"],
      description:
        "Browse public general-audience Reddit posts: subreddit <name>",
    },
    {
      name: "technews",
      description: "Get current Hacker News headlines",
    },
    {
      name: "animenews",
      description:
        "Read current anime headlines, with an optional title or topic",
    },
    {
      name: "telesticker",
      requires: ["TELEGRAM_STICKER_BOT_TOKEN"],
      description:
        "Import static or video stickers from a Telegram sticker set",
    },
  ],
  async run(ctx) {
    const { command, args, text, reply, signal } = ctx;
    const show = ctx.show ?? ((scene, words, options) => reply(words, options));
    try {
      if (command === "telesticker") return await telegram(ctx);
      if (command === "animenews") {
        const news = await animeNews(signal, text.slice(0, 120));
        return news
          ? await show("cinema", news)
          : await reply("No recent anime headlines matched.");
      }
      const result =
        command === "crypto"
          ? await crypto(args, ctx)
          : command === "translate"
            ? await translate(
                ctx.rawText ?? text,
                ctx.quoted?.text,
                signal,
                ctx.prefix,
              )
            : command === "technews"
              ? await techNews(signal)
              : command === "subreddit"
                ? await subreddit(text, signal)
                : await sourceSearch(text, command, signal);
      // Plain words mean nothing was found.
      return typeof result === "string"
        ? await reply(result)
        : await show(SCENES[command], result.text, { image: result.image });
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CommandError) throw error;
      ctx.log.warn(
        { code: error.code, httpStatus: error.status },
        "legacy_provider_failed",
      );
      throw new CommandError(
        "This service is unavailable right now. Try again later.",
      );
    }
  },
};
