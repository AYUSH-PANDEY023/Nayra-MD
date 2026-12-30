import { httpBytes } from "../core/http.js";

export async function youtubeThumbnail(url, { signal, log }) {
  if (typeof url !== "string" || !url) return;
  const details = { provider: "YouTube CDN", stage: "thumbnail" };
  const began = performance.now();
  log.info?.(details, "youtube_stage_started");
  try {
    const image = await httpBytes(url, {
      hosts: ["i.ytimg.com", "img.youtube.com"],
      signal,
    });
    if (image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff)
      throw Object.assign(new Error("Invalid YouTube thumbnail"), {
        code: "INVALID_RESPONSE",
      });
    log.info?.(
      { ...details, durationMs: Math.round(performance.now() - began) },
      "youtube_stage_completed",
    );
    return image;
  } catch (error) {
    signal.throwIfAborted();
    log.warn(
      {
        ...details,
        err: error,
        durationMs: Math.round(performance.now() - began),
      },
      "youtube_stage_failed",
    );
  }
}
