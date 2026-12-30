import { execFile } from "node:child_process";
import { open } from "node:fs/promises";
import { promisify } from "node:util";
import { ffmpegPath, ffmpegUnavailable } from "../core/ffmpeg.js";
import { CommandError } from "../core/moderation.js";

const exec = promisify(execFile);
// The largest picture phones play without trouble, and the size used when a
// video has to be converted, which keeps that quick on small servers.
const LONG_SIDE = 1920;
const SHORT_SIDE = 1088;
const CONVERTED_SIDE = 1280;
// WhatsApp loads files labelled as Apple's M4V or QuickTime and then shows
// only their preview picture.
const PLAIN_MP4 = /^(?:iso[m\d]|mp4[12]|avc1)$/;

export async function ffmpeg(args, { signal, timeout = 60_000 } = {}) {
  try {
    return await exec(ffmpegPath, ["-hide_banner", "-nostdin", ...args], {
      signal,
      timeout,
      windowsHide: true,
      maxBuffer: 4_000_000,
    });
  } catch (error) {
    signal?.throwIfAborted();
    if (error.code === "ENOENT") throw new CommandError(ffmpegUnavailable);
    throw error;
  }
}

// What a video file holds. FFmpeg describes a file, and then stops because it
// has nothing to write.
export async function videoDetails(path, signal) {
  const { stderr = "" } = await ffmpeg(
    ["-protocol_whitelist", "file", "-i", path],
    { signal, timeout: 20_000 },
  ).catch((error) => {
    if (error.name === "CommandError") throw error;
    signal?.throwIfAborted();
    return error;
  });
  const stream = (kind) =>
    new RegExp(`Stream #0:\\d.*?: ${kind}: (.*)`).exec(stderr)?.[1];
  const video = stream("Video");
  if (!video) return {};
  const number = (unit) => {
    const [, value, thousands] =
      new RegExp(`([\\d.]+)(k?) ${unit}\\b`).exec(video) ?? [];
    return Number(value ?? 0) * (thousands ? 1000 : 1);
  };
  const [, width, height] = /, (\d+)x(\d+)/.exec(video) ?? [];
  return {
    codec: /^\w+/.exec(video)?.[0],
    pixels: /, (\w+)/.exec(video)?.[1],
    width: Number(width),
    height: Number(height),
    fps: number("fps"),
    timescale: number("tbn"),
    audio: /^\w+/.exec(stream("Audio") ?? "")?.[0],
  };
}

// Phones start an MP4 while it is still arriving only when its index comes
// before the media, and in one part.
async function indexComesFirst(path) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const head = Buffer.alloc(16);
    let indexed = false;
    for (let at = 0, boxes = 0; at < size && boxes < 32; boxes++) {
      const { bytesRead } = await file.read(head, 0, 16, at);
      if (bytesRead < 12) return false;
      const type = head.toString("latin1", 4, 8);
      if (type === "ftyp" && !PLAIN_MP4.test(head.toString("latin1", 8, 12)))
        return false;
      if (["moof", "sidx"].includes(type)) return false;
      if (type === "mdat") return indexed;
      if (type === "moov") indexed = true;
      let length = head.readUInt32BE(0);
      if (length === 1) length = Number(head.readBigUInt64BE(8));
      if (length < 8) return false;
      at += length;
    }
    return false;
  } finally {
    await file.close();
  }
}

// Sites also hand out HEVC, VP9, AV1 and 4K videos. WhatsApp delivers those,
// but many phones then show only the preview picture. This returns the file
// itself when every phone can play it, and a converted copy otherwise.
export async function playableVideo(path, { signal, tempFile }) {
  const info = await videoDetails(path, signal);
  if (!info.codec || !info.width) throw new Error("The file holds no video");
  const [short, long] = [info.width, info.height].sort((a, b) => a - b);
  const keepVideo =
    info.codec === "h264" &&
    /^yuvj?420p$/.test(info.pixels) &&
    long <= LONG_SIDE &&
    short <= SHORT_SIDE &&
    info.fps <= 61;
  const keepAudio = !info.audio || info.audio === "aac";
  if (
    keepVideo &&
    keepAudio &&
    info.timescale <= 1_000_000 &&
    (await indexComesFirst(path))
  )
    return path;
  const output = await tempFile("mp4");
  await ffmpeg(
    [
      ...["-loglevel", "error", "-protocol_whitelist", "file", "-i", path],
      ...["-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn"],
      ...(keepVideo
        ? ["-c:v", "copy"]
        : [
            "-vf",
            `scale=w='min(${CONVERTED_SIDE},iw)':h='min(${CONVERTED_SIDE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p`,
            ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"],
            ...["-fpsmax", "60"],
          ]),
      ...(keepAudio ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "128k"]),
      ...["-video_track_timescale", "90000", "-movflags", "+faststart", output],
    ],
    { signal, timeout: keepVideo ? 60_000 : 5 * 60_000 },
  );
  return output;
}
