import { httpBytes } from "./http.js";
import { decodeEntities, htmlText } from "./web-search.js";
import { logText } from "../logger.js";

const FEED = "https://www.animenewsnetwork.com/news/rss.xml?ann-edition=w";
const HOSTS = ["www.animenewsnetwork.com", "animenewsnetwork.com"];

const tag = (item, name) =>
  new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)</" + name + ">").exec(
    item,
  )?.[1] ?? "";
// RSS fields are entity-encoded HTML, sometimes wrapped in CDATA.
const field = (item, name) =>
  htmlText(decodeEntities(tag(item, name).replace(/^<!\[CDATA\[|\]\]>$/g, "")));

export function parseNewsFeed(xml) {
  const articles = [];
  for (const [, item] of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    try {
      const link = new URL(field(item, "link"));
      if (
        link.protocol !== "https:" ||
        !HOSTS.includes(link.hostname) ||
        !link.pathname.startsWith("/news/")
      )
        continue;
      articles.push({
        title: field(item, "title"),
        summary: field(item, "description"),
        url: link.href,
        published: Date.parse(field(item, "pubDate")) || 0,
      });
    } catch {}
  }
  return articles;
}

// Latest Anime News Network headlines from its public RSS feed, optionally
// filtered to those mentioning every word of `query`.
export async function animeNews(signal, query = "") {
  const xml = (
    await httpBytes(FEED, { signal, max: 1_048_576, hosts: HOSTS })
  ).toString("utf8");
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1);
  const articles = parseNewsFeed(xml)
    .filter((article) => {
      const text = (article.title + " " + article.summary).toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => b.published - a.published)
    .slice(0, 4)
    .map(
      (article, i) =>
        `*${i + 1}. ${logText(article.title, 120)}*${article.summary ? `\n_${logText(article.summary, 160)}_` : ""}\n🔗 ${article.url.slice(0, 340)}`,
    );
  return articles.length
    ? "📰 *ANIME NEWS*\n_Anime News Network_\n\n" + articles.join("\n\n")
    : null;
}
