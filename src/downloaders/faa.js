import { setTimeout as delay } from "node:timers/promises";
import { parseTarget } from "tubepull";
import { readHeader } from "../core/media.js";
import { downloadBytes, publicUrl } from "../plugins/download.js";

const base = "https://api-faa.my.id";
const watch = (id) => `https://www.youtube.com/watch?v=${id}`;

export class FaaYouTube {
  constructor({ read = downloadBytes } = {}) {
    this.read = read;
    this.pending = Promise.resolve();
    this.lastRequest = 0;
  }
  async result(path, query, signal) {
    const run = this.pending.then(async () => {
      signal.throwIfAborted();
      await delay(Math.max(0, this.lastRequest + 600 - Date.now()), undefined, {
        signal,
      });
      this.lastRequest = Date.now();
      const url = new URL(path, base);
      url.search = new URLSearchParams(query).toString();
      const bytes = await this.read(url.href, {
        signal,
        maxBytes: 65_536,
        timeoutMs: 30_000,
      });
      signal.throwIfAborted();
      const data = JSON.parse(bytes.toString("utf8"));
      if (
        data?.status !== true ||
        !data.result ||
        typeof data.result !== "object"
      )
        throw new Error("Fallback API unavailable");
      return data.result;
    });
    this.pending = run.catch(() => {});
    return run;
  }
  async audio(id, signal) {
    const result = await this.result(
      "/faa/ytplay",
      { query: watch(id) },
      signal,
    );
    if (
      parseTarget(typeof result.url === "string" ? result.url : "").videoId !==
      id
    )
      throw new Error("Fallback returned a different YouTube video");
    const url = result.mp3 || result.download_url || result.downloadUrl;
    if (typeof url !== "string") throw new Error("Fallback audio missing");
    return { result, url: publicUrl(url).href };
  }
  async getInfo(id, { signal }) {
    const { result } = await this.audio(id, signal);
    return {
      id,
      url: watch(id),
      title: typeof result.title === "string" ? result.title : "YouTube",
      durationSec: Number(result.duration) || 0,
      author: typeof result.author === "string" ? result.author : undefined,
      thumbnails:
        typeof result.thumbnail === "string" ? [{ url: result.thumbnail }] : [],
      formats: [],
      fallback: true,
    };
  }
  async download(info, type, { signal, destination }) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
    let source;
    if (type === "audio") source = (await this.audio(info.id, deadline)).url;
    else {
      const result = await this.result(
        "/faa/ytmp4",
        { url: watch(info.id) },
        deadline,
      );
      if (result.format !== "mp4" || typeof result.download_url !== "string")
        throw new Error("Fallback video missing");
      source = publicUrl(result.download_url).href;
    }
    const bytes = await this.read(source, {
      signal: deadline,
      timeoutMs: 60_000,
      destination,
    });
    deadline.throwIfAborted();
    if (!Number.isSafeInteger(bytes) || bytes < 1)
      throw new Error("Invalid fallback media size");
    const data = await readHeader(destination, 8);
    const valid =
      type === "audio"
        ? data.subarray(0, 3).toString() === "ID3" ||
          (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)
        : data.subarray(4, 8).toString() === "ftyp";
    if (!valid)
      throw new Error("Fallback did not return the requested media format");
  }
}
