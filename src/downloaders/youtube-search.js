// Searches YouTube by reading its own results page, so it needs no API key and
// no other website.
import axios from "axios";
// The light build reads this 1-2 MB page in about 10 ms. The full one takes
// about 200 ms, and every other message waits meanwhile.
import { load } from "cheerio/slim";
import { GOOGLEBOT } from "../core/http.js";

const SITE = "https://www.youtube.com";
// YouTube's own filter for "Type: Video", without channels and playlists.
const VIDEOS_ONLY = "EgIQAQ==";
const PAGE_DATA = /^\s*var ytInitialData\s*=\s*/;

const failure = (message, code, status) =>
  Object.assign(new Error(message), { code, ...(status ? { status } : {}) });
const textOf = (value) =>
  value?.simpleText ??
  value?.runs?.map((run) => run?.text ?? "").join("") ??
  "";

// Every value stored under `name`, in page order and without ads. YouTube
// changes where it keeps its results, so their exact place isn't relied on.
function* find(node, name) {
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node))
    if (key === name) yield value;
    else if (key !== "adSlotRenderer") yield* find(value, name);
}

// The search data inside a results page.
export function pageData(html) {
  const $ = load(html);
  const script = $("script")
    .toArray()
    .map((element) => $(element).text())
    .find((text) => PAGE_DATA.test(text));
  try {
    return JSON.parse(script.replace(PAGE_DATA, "").replace(/;\s*$/, ""));
  } catch {
    throw failure("YouTube sent no search results", "INVALID_RESPONSE");
  }
}

// The videos in YouTube's search data. Live streams and premieres have no
// length and can't be downloaded, so they are left out.
export function videosIn(data, count = 5) {
  const found = [...find(data, "videoRenderer")];
  // An empty search says so with this message. Without it, YouTube changed.
  if (!found.length && find(data, "backgroundPromoRenderer").next().done)
    throw failure("YouTube's search data has changed", "INVALID_RESPONSE");
  const videos = new Map();
  for (const video of found) {
    const id = video?.videoId;
    const duration = textOf(video?.lengthText);
    if (!/^[\w-]{11}$/.test(id ?? "") || !duration || videos.has(id)) continue;
    videos.set(id, {
      id,
      url: `${SITE}/watch?v=${id}`,
      title: textOf(video.title),
      channel: textOf(video.ownerText ?? video.longBylineText),
      thumbnail: video.thumbnail?.thumbnails?.at(-1)?.url,
      duration,
    });
    if (videos.size === count) break;
  }
  return [...videos.values()];
}

async function request(options, signal) {
  try {
    const { data } = await axios.request({
      baseURL: SITE,
      maxContentLength: 8 * 1_048_576,
      maxRedirects: 0,
      timeout: 8_000,
      signal,
      ...options,
      headers: {
        "User-Agent": GOOGLEBOT,
        "Accept-Language": "en-US,en;q=0.9",
        // Answers the cookie question that European servers get instead of
        // the results.
        Cookie: "SOCS=CAI",
      },
    });
    return data;
  } catch (error) {
    signal?.throwIfAborted();
    // Axios errors carry the whole request, which doesn't belong in the logs.
    const status = error.response?.status;
    throw failure(
      "YouTube search failed",
      status ? "HTTP_STATUS" : error.code,
      status,
    );
  }
}

const SOURCES = [
  async (query, signal) =>
    pageData(
      await request(
        {
          url: "/results",
          params: { search_query: query, sp: VIDEOS_ONLY },
          responseType: "text",
        },
        signal,
      ),
    ),
  // After about five quick searches YouTube replaces the page with a robot
  // check for some ten seconds. The page's own data source still answers.
  (query, signal) =>
    request(
      {
        method: "post",
        url: "/youtubei/v1/search",
        params: { prettyPrint: false },
        data: {
          context: {
            client: { clientName: "WEB", clientVersion: "2.20261222.00.00" },
          },
          query,
          params: VIDEOS_ONLY,
        },
      },
      signal,
    ),
];

export async function searchYouTube(query, { signal } = {}) {
  let problem;
  for (const source of SOURCES)
    try {
      return videosIn(await source(query, signal));
    } catch (error) {
      signal?.throwIfAborted();
      problem = error;
    }
  throw problem;
}
