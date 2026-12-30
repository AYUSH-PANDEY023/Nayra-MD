import { createHash, randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { BoundedCache } from "../core/cache.js";
import { firstFrame } from "../core/ffmpeg.js";
import { httpBytes, httpJson } from "../core/http.js";
import { CommandError } from "../core/moderation.js";
import { renderShowcase } from "./deck-showcase.js";

const api = "https://fantox-mazuko-api.vercel.app";
const site = "https://mazoku.cc/card/";
const cdn = "cdn7.mazoku.cc";
const imageUrl = (id) => `https://${cdn}/cards/${id}.webp`;
// SSR and UR cards are animations of up to 10 MB. Asked for as .jpg with one
// of the widths the site uses, they come as a small video instead, and other
// cards as a picture.
const previewUrl = (id, width) =>
  `https://${cdn}/cards/${id}.jpg?width=${width}`;
const isVideo = (data) => data.length > 4 && data.readUInt32BE() === 0x1a45dfa3;
const tiers = ["C", "R", "SR", "SSR", "UR"];
const legacy = {
  1: "C",
  2: "R",
  3: "SR",
  4: "SSR",
  5: "UR",
  6: "UR",
  SPECIAL: "S",
};
const indexFile = new URL("../../assets/mazoku-index.json.gz", import.meta.url);
let pools;

export const isMazokuId = (value) =>
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value ?? "");
export const mazokuFilter = (value) => {
  const tier = value?.toUpperCase();
  return [...tiers, "S"].includes(tier) ? tier : legacy[tier];
};
export const matchesMazokuTier = (card, filter) =>
  !filter || (filter === "S" ? card.type === "special" : card.tier === filter);

const clean = (value, max) =>
  typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ")
        .trim()
        .slice(0, max)
        .toWellFormed()
    : "";
const unavailable = () =>
  new CommandError(
    "The Mazoku catalog is temporarily unavailable. Try again shortly.",
  );

function normalize(row) {
  const id =
    typeof row?.url === "string" && row.url.startsWith(site)
      ? row.url.slice(site.length).toLowerCase()
      : "";
  const name = clean(row?.name, 100);
  if (
    !isMazokuId(id) ||
    !name ||
    !tiers.includes(row.tier) ||
    !["regular", "special"].includes(row.type) ||
    row.card !== imageUrl(id)
  )
    throw unavailable();
  return {
    id,
    name,
    about: clean(row.about, 100),
    tier: row.tier,
    type: row.type,
    batch: Number.isSafeInteger(row.batch) && row.batch >= 0 ? row.batch : null,
    versions: clean(row.versions, 24),
    makers: (Array.isArray(row.cardMakers) ? row.cardMakers : [])
      .slice(0, 4)
      .map((maker) => clean(maker?.name, 42))
      .filter(Boolean),
  };
}

async function index() {
  pools ??= readFile(indexFile)
    .then((bytes) => JSON.parse(gunzipSync(bytes)))
    .catch(() => {
      pools = undefined;
      throw unavailable();
    });
  return pools;
}

export class MazokuCatalog {
  constructor({ json = httpJson, bytes = httpBytes, now = Date.now } = {}) {
    this.json = json;
    this.bytes = bytes;
    this.details = new BoundedCache(128, 15 * 60_000, now);
    // Rendered card art, so decks and repeat views don't wait on the CDN.
    this.images = new BoundedCache(64, 30 * 60_000, now);
  }

  async request(path, signal, max = 64_000) {
    try {
      return await this.json(api + path, {
        signal,
        max,
        hosts: [new URL(api).hostname],
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (error.status === 404) return null;
      if (error.code === "MEDIA_LIMIT" && path.startsWith("/card/name/"))
        throw new CommandError(
          "That search is too broad. Enter more of the card name.",
        );
      throw unavailable();
    }
  }

  async byId(id, signal) {
    if (!isMazokuId(id)) return null;
    const key = id.toLowerCase();
    const cached = this.details.get(key);
    if (cached) return cached;
    const row = await this.request(`/card/id/${key}`, signal);
    if (!row) return null;
    const card = normalize(row);
    if (card.id !== key) throw unavailable();
    return this.details.set(key, card);
  }

  async random(signal) {
    return normalize(await this.request("/random", signal));
  }

  async search(query, { tier, page = 1, size = 8, signal } = {}) {
    const rows = await this.request(
      `/card/name/${encodeURIComponent(query)}`,
      signal,
      16 * 1024 ** 2,
    );
    if (!Array.isArray(rows)) throw unavailable();
    const start = (page - 1) * size;
    const matches = rows.filter((row) => matchesMazokuTier(row ?? {}, tier));
    // Cards with exactly this name come first.
    const wanted = query.trim().toLowerCase();
    const exact = (row) => String(row.name).trim().toLowerCase() === wanted;
    const cards = [
      ...matches.filter(exact),
      ...matches.filter((row) => !exact(row)),
    ]
      .slice(start, start + size)
      .map(normalize);
    return { cards, total: matches.length };
  }

  async draw(filters, signal) {
    const ids = await index();
    const used = new Set();
    const pending = filters.map((filter) => {
      const candidates = ids[filter];
      let position = randomInt(candidates.length);
      while (used.has(candidates[position]))
        position = (position + 1) % candidates.length;
      const id = candidates[position];
      used.add(id);
      return { id, filter };
    });
    const cards = [];
    for (let offset = 0; offset < pending.length; offset += 5) {
      const slice = pending.slice(offset, offset + 5);
      cards.push(
        ...(await Promise.all(
          slice.map(async ({ id, filter }) => {
            const card = await this.byId(id, signal);
            if (
              !card ||
              !matchesMazokuTier(card, filter) ||
              (filter !== "S" && card.type !== "regular")
            )
              throw unavailable();
            return card;
          }),
        )),
      );
    }
    return cards;
  }

  async list(tier, { page, size = 8, signal }) {
    const ids = (await index())[tier];
    const start = (page - 1) * size;
    const cards = await Promise.all(
      ids.slice(start, start + size).map((id) => this.byId(id, signal)),
    );
    return { cards: cards.filter(Boolean), total: ids.length };
  }

  async shop(week, filters) {
    const pools = await index();
    const used = new Set();
    return filters.map((filter, slot) => {
      const hash = createHash("sha256")
        .update(`${week}:${filter}:${slot}`)
        .digest();
      const pool = pools[filter];
      let position = hash.readUInt32BE() % pool.length;
      while (used.has(pool[position])) position = (position + 1) % pool.length;
      const id = pool[position];
      used.add(id);
      return id;
    });
  }

  async art(id, signal, width = 540) {
    if (!isMazokuId(id)) return undefined;
    const key = `${id.toLowerCase()}:${width}`;
    const cached = this.images.get(key);
    if (cached) return cached;
    // Mazoku's CDN can take several seconds to serve a card it hasn't cached,
    // so allow a generous first attempt and one shorter retry.
    // The retry asks for the small picture, which comes sooner.
    for (const [size, timeout] of [
      [width > 360 ? 750 : 300, 8000],
      [300, 4000],
    ]) {
      const deadline = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
        : AbortSignal.timeout(timeout);
      try {
        let data = await this.bytes(previewUrl(id, size), {
          signal: deadline,
          hosts: [cdn],
          max: 8_000_000,
          // Whole pictures are smaller than this, and so is the start of a
          // video up to its first frame.
          first: size > 300 ? 500_000 : 150_000,
        });
        if (isVideo(data)) data = await firstFrame(data, deadline);
        const { default: sharp } = await import("sharp");
        const image = await sharp(data, { limitInputPixels: 16_000_000 })
          .resize({ width, withoutEnlargement: true })
          .jpeg({ quality: 80 })
          .toBuffer();
        return this.images.set(key, image);
      } catch {
        signal?.throwIfAborted();
      }
    }
    return undefined;
  }

  async deckArt({ cards, background, ...labels }, signal) {
    const deadline = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(13_000)])
      : AbortSignal.timeout(13_000);
    const { default: sharp } = await import("sharp");
    const arts = await Promise.all(
      cards.map((card) =>
        card.jpeg
          ? Buffer.from(card.jpeg, "base64")
          : this.art(card.id, deadline, 360).catch(() => undefined),
      ),
    );
    signal?.throwIfAborted();
    return renderShowcase(sharp, {
      ...labels,
      cards,
      arts,
      background: background && Buffer.from(background, "base64"),
    });
  }
}
