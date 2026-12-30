// Keyless web search. Scrapes Bing and DuckDuckGo result pages, keeps only
// results that actually match the query (both engines serve unrelated
// "decoy" results to automated clients), and falls back to Groq's built-in
// browser search when scraping finds nothing usable.
import { httpBytes } from "./http.js";
import { groqModels, groqWebResearch, resolveGroqKey } from "./groq.js";
import { whatsappText } from "./chatbot.js";

const BROWSER = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  Accept: "text/html,application/xhtml+xml",
};
const PAGE_LIMIT = 1_048_576;
const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const STOP_WORDS = new Set(
  "a an and are as at be by can do does for from how i in is it me my of on or the to was what when where which who why will with you your today latest news".split(
    " ",
  ),
);

export const decodeEntities = (value) =>
  String(value ?? "").replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, code) => {
      if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? match;
      const point =
        code[1].toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : Number(code.slice(1));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    },
  );
export const htmlText = (value) =>
  decodeEntities(String(value ?? "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

// Splits `site:example.com/path` operators out of the query.
export function parseQuery(query) {
  const sites = [];
  const terms = String(query ?? "")
    .replace(/\bsite:(\S+)/gi, (_, site) => {
      sites.push(site.toLowerCase().replace(/^https?:\/\//, ""));
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { terms, sites };
}

const keywords = (terms) =>
  [
    ...new Set(
      terms
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length > 1 && !STOP_WORDS.has(word)),
    ),
  ].slice(0, 12);

const safeUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
};

export function matchesSite(link, sites) {
  if (!sites.length) return true;
  const url = safeUrl(link);
  if (!url) return false;
  const host = url.hostname.replace(/^www\./, "");
  return sites.some((site) => {
    const [domain, ...path] = site.split("/");
    const bare = domain.replace(/^www\./, "");
    return (
      (host === bare || host.endsWith("." + bare)) &&
      url.pathname.startsWith("/" + path.join("/"))
    );
  });
}

// Whether a text has a word of the query, also with an ending ("cats"). Parts
// of other words don't count ("art" in "start"), except in languages written
// without spaces.
const mentions = (text, word) =>
  /^[a-z\d]+$/.test(word)
    ? new RegExp(`(?<![a-z\\d])${word}[a-z]{0,3}(?![a-z\\d])`).test(text)
    : text.includes(word);
// A result is relevant when its title, snippet or URL mentions at least
// 60% of the query's keywords.
export function relevant(result, words) {
  if (!words.length) return true;
  const haystack = (
    result.title +
    " " +
    result.snippet +
    " " +
    decodeURIComponent(result.url).replace(/[-_/.]/g, " ")
  ).toLowerCase();
  const hits = words.filter((word) => mentions(haystack, word)).length;
  return hits >= Math.max(1, Math.floor(words.length * 0.6));
}

function bingTarget(href) {
  const url = safeUrl(decodeEntities(href));
  if (!url) return undefined;
  if (url.hostname.endsWith("bing.com") && url.pathname === "/ck/a") {
    const encoded = url.searchParams.get("u");
    if (!encoded?.startsWith("a1")) return undefined;
    return safeUrl(Buffer.from(encoded.slice(2), "base64url").toString("utf8"))
      ?.href;
  }
  return url.hostname.endsWith("bing.com") ? undefined : url.href;
}

export function parseBing(html) {
  const results = [];
  for (const [, block] of String(html).matchAll(
    /<li class="b_algo"[^>]*>([\s\S]*?)<\/li>/g,
  )) {
    const link = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(
      block,
    );
    const url = link && bingTarget(link[1]);
    if (!url) continue;
    const snippet =
      /<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(block) ??
      /<div class="b_caption"[^>]*>([\s\S]*?)<\/div>/.exec(block);
    results.push({
      title: htmlText(link[2]),
      url,
      snippet: snippet
        ? htmlText(snippet[1]).replace(/\s*… Read more$/, "")
        : "",
    });
  }
  return results;
}

function duckTarget(href) {
  const raw = decodeEntities(href);
  const url = safeUrl(raw.startsWith("//") ? "https:" + raw : raw);
  if (!url) return undefined;
  if (url.hostname.endsWith("duckduckgo.com")) {
    // Ads go through /y.js; organic results through /l/?uddg=<url>.
    if (url.pathname !== "/l/") return undefined;
    return safeUrl(url.searchParams.get("uddg") ?? "")?.href;
  }
  return url.href;
}

export function parseDuckDuckGo(html) {
  const results = [];
  for (const [, block] of String(html).matchAll(
    /<div class="[^"]*\bresult\b[^"]*">([\s\S]*?)<div class="clear"><\/div>/g,
  )) {
    if (/result--ad/.test(block)) continue;
    const link =
      /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(
        block,
      );
    const url = link && duckTarget(link[1]);
    if (!url) continue;
    const snippet = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    results.push({
      title: htmlText(link[2]),
      url,
      snippet: snippet ? htmlText(snippet[1]) : "",
    });
  }
  return results;
}

const ENGINES = [
  {
    name: "Bing",
    async fetch(query, signal) {
      const url = new URL("https://www.bing.com/search");
      url.search = new URLSearchParams({
        q: query,
        form: "QBLH",
        mkt: "en-US",
      });
      return httpBytes(url.href, {
        signal,
        max: PAGE_LIMIT,
        hosts: ["www.bing.com"],
        headers: {
          ...BROWSER,
          Cookie: "SRCHHPGUSR=SRCHLANG=en&ADLT=STRICT; _EDGE_S=mkt=en-us",
        },
      });
    },
    parse: parseBing,
  },
  {
    name: "DuckDuckGo",
    async fetch(query, signal) {
      return httpBytes("https://html.duckduckgo.com/html/", {
        signal,
        max: PAGE_LIMIT,
        hosts: ["html.duckduckgo.com"],
        method: "POST",
        body: new URLSearchParams({ q: query, kp: "1" }).toString(),
        headers: {
          ...BROWSER,
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: "https://html.duckduckgo.com/",
        },
      });
    },
    parse: parseDuckDuckGo,
  },
];

// Scrapes each engine in turn and returns `{ engine, results }` from the
// first one that yields relevant results, or `{ results: [] }`.
export async function scrapeSearch(query, { signal, count = 5, log } = {}) {
  const { terms, sites } = parseQuery(query);
  const words = keywords(terms);
  for (const engine of ENGINES) {
    signal?.throwIfAborted();
    try {
      const html = (await engine.fetch(query, signal)).toString("utf8");
      const seen = new Set();
      const rows = engine
        .parse(html)
        .filter((row) => !seen.has(row.url) && seen.add(row.url));
      const matching = rows.filter(
        (row) => matchesSite(row.url, sites) && relevant(row, words),
      );
      // When most results are about something else, the few that fit only do so
      // by chance.
      const results =
        matching.length * 2 < rows.length ? [] : matching.slice(0, count);
      log?.debug?.(
        { engine: engine.name, count: results.length },
        "web_search_scraped",
      );
      if (results.length) return { engine: engine.name, results };
    } catch (error) {
      signal?.throwIfAborted();
      log?.debug?.(
        { engine: engine.name, code: error.code, httpStatus: error.status },
        "web_search_engine_failed",
      );
    }
  }
  return { results: [] };
}

// Research notes from Groq's browser search, formatted for WhatsApp, used
// when scraping fails.
// Returns undefined when no Groq key is configured.
export async function researchSearch(query, signal, question = query) {
  const groqKey = resolveGroqKey(process.env);
  if (!groqKey) return undefined;
  return whatsappText(
    await groqWebResearch(
      { groqKey, groqModels: groqModels(process.env) },
      query,
      question,
      signal,
    ),
  );
}
