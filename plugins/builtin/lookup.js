import { httpJson } from "../../src/core/http.js";
import { artwork, card } from "../../src/core/pictures.js";

const WEATHER = {
  0: "☀️ Clear sky",
  1: "🌤️ Mainly clear",
  2: "⛅ Partly cloudy",
  3: "☁️ Overcast",
  45: "🌫️ Fog",
  48: "🌫️ Rime fog",
  51: "🌦️ Light drizzle",
  53: "🌦️ Drizzle",
  55: "🌧️ Heavy drizzle",
  56: "🌧️ Freezing drizzle",
  57: "🌧️ Freezing drizzle",
  61: "🌦️ Light rain",
  63: "🌧️ Rain",
  65: "🌧️ Heavy rain",
  66: "🌧️ Freezing rain",
  67: "🌧️ Freezing rain",
  71: "🌨️ Light snow",
  73: "🌨️ Snow",
  75: "❄️ Heavy snow",
  77: "🌨️ Snow grains",
  80: "🌦️ Rain showers",
  81: "🌧️ Rain showers",
  82: "⛈️ Violent showers",
  85: "🌨️ Snow showers",
  86: "❄️ Heavy snow showers",
  95: "⛈️ Thunderstorm",
  96: "⛈️ Thunderstorm with hail",
  99: "⛈️ Thunderstorm with hail",
};

const wordsOf = (value) =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
// How much of what someone typed is in a song's title and artist, from 0 to 1.
const fits = (query, title, artist) => {
  const words = wordsOf(query).filter(
      (word) => !/^(?:by|the|lyrics)$/.test(word),
    ),
    found = new Set(wordsOf(`${title} ${artist}`));
  return words.length
    ? words.filter((word) => found.has(word)).length / words.length
    : 0;
};
// Apple's catalogue lists the song most people mean first.
async function wellKnownSong(query, { signal, log }) {
  try {
    const { results } = await httpJson(
      `https://itunes.apple.com/search?${new URLSearchParams({ term: query, media: "music", entity: "song", limit: "5" })}`,
      { signal, timeout: 5_000 },
    );
    const song = results?.find(
      (row) => fits(query, row.trackName, row.artistName) >= 0.6,
    );
    return (
      song && {
        title: song.trackName.replace(/\s*[([](?:feat|with|from)\b.*$/i, ""),
        artist: song.artistName,
        cover: song.artworkUrl100?.replace(/\/100x100bb\./, "/800x800bb."),
      }
    );
  } catch (err) {
    signal.throwIfAborted();
    log.warn({ err }, "song_search_unavailable");
    return undefined;
  }
}

async function getJson(url, signal) {
  const response = await fetch(url, {
    headers: { "User-Agent": "Nayra-MD", Accept: "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Lookup returned ${response.status}`);
  return response.json();
}

const clip = (text, length) =>
  text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;

async function weather(place, { signal, log }) {
  const geo = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(place)}`,
    signal,
  );
  const spot = geo?.results?.[0];
  if (!spot) return `Could not find a place called "${place}".`;
  const params = new URLSearchParams({
    latitude: spot.latitude,
    longitude: spot.longitude,
    current:
      "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation,is_day",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "3",
  });
  const data = await getJson(
    `https://api.open-meteo.com/v1/forecast?${params}`,
    signal,
  );
  if (!data?.current) return "Weather data is unavailable for that place.";
  const now = data.current;
  const unit = data.current_units ?? {};
  const days = data.daily.time.map((date, index) => {
    const label =
      index === 0
        ? "Today"
        : new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
            weekday: "short",
            timeZone: "UTC",
          });
    return `${label}: ${WEATHER[data.daily.weather_code[index]] ?? "—"} · ${Math.round(data.daily.temperature_2m_min[index])}°–${Math.round(data.daily.temperature_2m_max[index])}° · 💧${data.daily.precipitation_probability_max[index] ?? 0}%`;
  });
  const sky = (WEATHER[now.weather_code] ?? "Current conditions").replace(
    /^\P{L}+/u,
    "",
  );
  const image = await card(
    "weatherCard",
    [
      {
        place: [spot.name, spot.country].filter(Boolean).join(", "),
        temperature: `${Math.round(now.temperature_2m)}°`,
        note: `${sky} · feels like ${Math.round(now.apparent_temperature)}°`,
        code: now.weather_code,
        day: now.is_day !== 0,
      },
    ],
    { signal, log },
  );
  const text = [
    `📍 *${[spot.name, spot.admin1, spot.country].filter(Boolean).join(", ")}*`,
    `${WEATHER[now.weather_code] ?? "Current conditions"}`,
    `🌡️ ${Math.round(now.temperature_2m)}${unit.temperature_2m ?? "°C"} (feels like ${Math.round(now.apparent_temperature)}°)`,
    `💧 Humidity ${now.relative_humidity_2m}% · 💨 Wind ${Math.round(now.wind_speed_10m)} ${unit.wind_speed_10m ?? "km/h"}`,
    "",
    ...days,
  ].join("\n");
  return { text, image };
}

async function define(word, { signal }) {
  const entries = await getJson(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    signal,
  );
  if (!Array.isArray(entries) || !entries.length)
    return `No definition found for "${word}".`;
  const entry = entries[0];
  const phonetic =
    entry.phonetic ?? entry.phonetics?.find((item) => item.text)?.text;
  const lines = [`📖 *${entry.word}*${phonetic ? `  ${phonetic}` : ""}`];
  for (const meaning of entries.flatMap((item) => item.meanings).slice(0, 4)) {
    lines.push("", `🔹 *${meaning.partOfSpeech}*`);
    for (const [index, item] of meaning.definitions.slice(0, 3).entries()) {
      lines.push(`${index + 1}. ${clip(item.definition, 300)}`);
      if (item.example) lines.push(`      _“${clip(item.example, 200)}”_`);
    }
    if (meaning.synonyms?.length)
      lines.push(`🔁 ${meaning.synonyms.slice(0, 6).join(", ")}`);
  }
  return { text: lines.join("\n") };
}

async function wiki(topic, { signal, log }) {
  const search = await getJson(
    `https://en.wikipedia.org/w/api.php?action=opensearch&limit=1&namespace=0&format=json&search=${encodeURIComponent(topic)}`,
    signal,
  );
  const title = search?.[1]?.[0];
  if (!title) return `No Wikipedia article found for "${topic}".`;
  const page = await getJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
    signal,
  );
  if (!page?.extract) return `No summary is available for "${title}".`;
  // Wikipedia makes thumbnails in a few set widths.
  const width = page.originalimage?.width >= 960 ? 960 : 500;
  const image = await artwork(
    page.thumbnail?.source?.replace(/\/\d+px-/, `/${width}px-`),
    { signal, log },
  );
  const text = [
    `📚 *${page.title}*`,
    page.description ? `_${page.description}_` : null,
    "",
    clip(page.extract, 2500),
    "",
    page.content_urls?.desktop?.page,
  ]
    .filter((line) => line !== null && line !== undefined)
    .join("\n");
  return { text, image };
}

async function lyrics(query, { signal, log }) {
  const search = async (params) =>
    (
      (await getJson(
        `https://lrclib.net/api/search?${new URLSearchParams(params)}`,
        signal,
      )) ?? []
    ).filter((item) => item.plainLyrics?.trim());
  const known = await wellKnownSong(query, { signal, log });
  let song = known
    ? (
        await search({ track_name: known.title, artist_name: known.artist })
      ).find((item) => fits(known.artist, "", item.artistName) >= 0.5)
    : undefined;
  if (!song) {
    // Otherwise the closest match, but never a song nobody asked for.
    const scored = (await search({ q: query }))
      .map((item) => ({
        item,
        score: fits(query, item.trackName, item.artistName),
      }))
      .sort((a, b) => b.score - a.score);
    if (scored[0]?.score >= 0.6) song = scored[0].item;
  }
  if (!song)
    return `No lyrics found for "${query}". Try the song's name together with the artist.`;
  const header = `🎵 *${song.trackName}*\n👤 ${song.artistName}${song.albumName ? ` · ${song.albumName}` : ""}\n\n`;
  const cover =
    known && fits(known.artist, "", song.artistName) >= 0.5
      ? known.cover
      : undefined;
  const image = await artwork(cover, { signal, log });
  const text = song.plainLyrics.trim();
  const first = 3900 - header.length;
  if (text.length <= first) return { text: header + text, image };
  const rest = text.slice(first);
  return {
    text: header + text.slice(0, first),
    image,
    more: rest.length > 3900 ? `${rest.slice(0, 3880)}\n…` : rest,
  };
}

async function github(query, { signal, log }) {
  if (!/^[A-Za-z0-9-]{1,39}(?:\/[\w.-]{1,100})?$/.test(query))
    return "Use a GitHub username or user/repository, e.g. FantoX or nodejs/node.";
  const repo = query.includes("/");
  const data = await getJson(
    `https://api.github.com/${repo ? "repos" : "users"}/${query}`,
    signal,
  );
  if (!data) return `GitHub has no ${repo ? "repository" : "user"} "${query}".`;
  const count = (value) => Number(value ?? 0).toLocaleString("en-US");
  const image = await artwork(
    repo
      ? `https://opengraph.githubassets.com/nayra/${data.full_name}`
      : data.avatar_url,
    { signal, log },
  );
  if (repo) {
    const text = [
      `📦 *${data.full_name}*`,
      data.description ? `_${clip(data.description, 300)}_` : null,
      "",
      `⭐ *Stars:* ${count(data.stargazers_count)}`,
      `🍴 *Forks:* ${count(data.forks_count)}`,
      `🐞 *Open issues:* ${count(data.open_issues_count)}`,
      `💻 *Language:* ${data.language ?? "unknown"}`,
      data.license?.spdx_id && data.license.spdx_id !== "NOASSERTION"
        ? `📜 *License:* ${data.license.spdx_id}`
        : null,
      `🕒 *Updated:* ${data.pushed_at?.slice(0, 10) ?? "unknown"}`,
      "",
      `🔗 ${data.html_url}`,
    ]
      .filter((line) => line !== null)
      .join("\n");
    return { text, image };
  }
  const text = [
    `👤 *${data.name ?? data.login}* (@${data.login})`,
    data.bio ? `_${clip(data.bio, 300)}_` : null,
    "",
    `📦 *Public repos:* ${count(data.public_repos)}`,
    `👥 ${count(data.followers)} followers · ${count(data.following)} following`,
    data.company ? `🏢 *Company:* ${data.company}` : null,
    data.location ? `📍 *Location:* ${data.location}` : null,
    data.blog ? `🌐 *Website:* ${data.blog}` : null,
    `📅 *Joined:* ${data.created_at?.slice(0, 10) ?? "unknown"}`,
    "",
    `🔗 ${data.html_url}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
  return { text, image };
}

async function short(query, { signal }) {
  let url;
  try {
    url = new URL(query);
  } catch {
    return "Send a full link starting with http:// or https://.";
  }
  if (!["http:", "https:"].includes(url.protocol))
    return "Only http and https links can be shortened.";
  const response = await fetch(
    `https://tinyurl.com/api-create.php?url=${encodeURIComponent(url.href)}`,
    {
      headers: { "User-Agent": "Nayra-MD" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    },
  );
  const result = (await response.text()).trim();
  if (!response.ok || !result.startsWith("https://tinyurl.com/"))
    throw new Error(`TinyURL returned ${response.status}`);
  return `🔗 ${result}`;
}

const LOOKUPS = { weather, define, wiki, lyrics, github, short };
const USAGE = {
  weather: "weather <city>",
  define: "define <word>",
  wiki: "wiki <topic>",
  lyrics: "lyrics <song name and artist>",
  github: "github <username or user/repository>",
  short: "short <link>",
};
const MAX_QUERY = { short: 2000 };

// The clip for a result that has no picture of its own.
const SCENES = {
  weather: "globe",
  define: "search",
  wiki: "search",
  lyrics: "cinema",
  github: "tools",
  short: "globe",
};

export default {
  name: "lookup",
  version: "1.0.0",
  commands: [
    {
      name: "weather",
      aliases: ["forecast"],
      description: "Current weather and a 3-day forecast for a place",
    },
    {
      name: "define",
      aliases: ["dict", "meaning"],
      description: "Look up an English word in the dictionary",
    },
    {
      name: "wiki",
      aliases: ["wikipedia"],
      description: "Summarise a Wikipedia article",
    },
    {
      name: "lyrics",
      aliases: ["lyric"],
      description: "Find the lyrics of a song",
    },
    {
      name: "github",
      aliases: ["gh"],
      description: "Show a GitHub user or repository",
    },
    {
      name: "short",
      aliases: ["shorturl", "tinyurl"],
      description: "Shorten a long link",
    },
  ],
  async run({
    command,
    text,
    prefix,
    reply,
    show = (scene, words, options) => reply(words, options),
    signal,
    log,
  }) {
    signal.throwIfAborted();
    const query = text.trim();
    if (!query || query.length > (MAX_QUERY[command] ?? 100))
      return reply(`Use ${prefix}${USAGE[command]}`);
    let result;
    try {
      result = await LOOKUPS[command](query, { signal, log });
    } catch (error) {
      signal.throwIfAborted();
      log.warn({ err: error, command }, "lookup_failed");
      return reply("That service is unavailable right now. Try again later.");
    }
    if (typeof result === "string") return reply(result);
    const { text: words, image, more } = result;
    await show(SCENES[command], words, { image });
    if (more) await reply(more);
  },
};
