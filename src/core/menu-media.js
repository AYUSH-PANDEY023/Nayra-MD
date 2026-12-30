import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const cache = new Map();

const isMp4 = (data) => data.subarray(4, 8).toString("latin1") === "ftyp";

async function read(source) {
  if (source.startsWith("https://")) {
    const response = await fetch(source, {
      headers: { "User-Agent": "Nayra-MD" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok || !response.url.startsWith("https://"))
      throw new Error(`Menu media returned ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }
  const path = resolve(source);
  return readFile(path);
}

async function load(source) {
  const data = await read(source);
  if (isMp4(data))
    return { type: "video", data, mimetype: "video/mp4", gifPlayback: true };
  const { default: sharp } = await import("sharp");
  return {
    type: "image",
    data: await sharp(data, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#0d1028" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer(),
    mimetype: "image/jpeg",
  };
}

export function menuMedia(source) {
  if (!source) return Promise.resolve(null);
  if (!cache.has(source))
    cache.set(
      source,
      load(source).catch((error) => {
        cache.delete(source);
        throw error;
      }),
    );
  return cache.get(source);
}
