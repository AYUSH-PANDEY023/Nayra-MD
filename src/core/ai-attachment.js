import { Worker } from "node:worker_threads";
import { findMedia, readMedia } from "./media.js";
import { isTransient } from "./identity.js";
import { CommandError } from "./moderation.js";

const MiB = 1024 * 1024;
const types = new Map([
  ["jpeg", "image/jpeg"],
  ["jpg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
  ["txt", "text/plain"],
  ["json", "application/json"],
  ["csv", "text/csv"],
  ["md", "text/markdown"],
  ["doc", "application/msword"],
  [
    "docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
]);
const unsupported =
  "Use a JPEG, PNG or WebP image, or a TXT, JSON, CSV, Markdown, DOC or DOCX file.";

function classify({ kind, node }) {
  const type = String(node.mimetype ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const name = String(node.fileName ?? "");
  const ext = name.split(".").at(-1).toLowerCase();
  const expected = types.get(ext);
  if (
    kind === "image" &&
    !name &&
    ["image/jpeg", "image/png", "image/webp"].includes(type)
  )
    return { image: type.slice(6), maxBytes: 5 * MiB };
  if (
    !["image", "document"].includes(kind) ||
    !expected ||
    !name.includes(".") ||
    /[\p{Cc}\p{Bidi_Control}\\/]/u.test(name)
  )
    throw new CommandError(unsupported);
  const image = expected.startsWith("image/");
  const word = ext === "doc" || ext === "docx";
  const generic = !type || type === "application/octet-stream";
  const plain = !word && !image && type === "text/plain";
  const json = ext === "json" && type === "text/json";
  if (
    (kind === "image" && !image) ||
    (type !== expected && !generic && !plain && !json)
  )
    throw new CommandError(
      "The file type and extension do not match. " + unsupported,
    );
  if (image) return { image: expected.slice(6), maxBytes: 5 * MiB };
  return { ext, word, maxBytes: word ? 2 * MiB : 65536 };
}

async function prepareImage(data, format) {
  const { default: sharp } = await import("sharp");
  const signatures = {
    jpeg: "ffd8ff",
    png: "89504e470d0a1a0a",
    webp: "52494646",
  };
  if (
    !data.subarray(0, 8).toString("hex").startsWith(signatures[format]) ||
    (format === "webp" && data.toString("ascii", 8, 12) !== "WEBP")
  )
    throw new CommandError("The image data does not match its file type.");
  const image = sharp(data, {
    limitInputPixels: 24_000_000,
    failOn: "warning",
  });
  const info = await image.metadata();
  if (info.format !== format || info.pages > 1)
    throw new CommandError("Send a single still JPEG, PNG or WebP image.");
  const jpeg = await image
    .rotate()
    .resize(2048, 2048, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "white" })
    .jpeg({ quality: 88 })
    .toBuffer();
  return jpeg.toString("base64");
}

async function wordText(data, ext, signal) {
  const worker = new Worker(new URL("./ai-word-worker.js", import.meta.url), {
    workerData: { data, ext },
    execArgv: [],
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 8 },
  });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
  const stop = () => void worker.terminate();
  deadline.addEventListener("abort", stop, { once: true });
  try {
    return await new Promise((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Word parser stopped")));
    });
  } finally {
    deadline.removeEventListener("abort", stop);
    await worker.terminate();
  }
}

export async function readAIAttachment(download, details, message, signal) {
  const attached = findMedia(details.content);
  const content = attached ? details.content : details.quoted?.content;
  if (attached ? isTransient(message.message) : details.quoted?.transient)
    throw new CommandError(
      "View-once and disappearing attachments cannot be sent to AI.",
    );
  const { image, ext, word, maxBytes } = classify(
    attached ?? findMedia(content),
  );
  try {
    signal.throwIfAborted();
    const { data } = await readMedia(download, [content], { signal, maxBytes });
    signal.throwIfAborted();
    if (image) return { image: await prepareImage(data, image) };
    const text = word
      ? await wordText(data, ext, signal)
      : new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (!text?.trim() || /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text))
      throw new CommandError(
        "Send a readable text document without binary data.",
      );
    if (text.length > 24000)
      throw new CommandError(
        "Send a shorter document of up to 24,000 characters.",
      );
    if (ext === "json") {
      try {
        JSON.parse(text);
      } catch {
        throw new CommandError("The attachment is not valid JSON.");
      }
    }
    return { text: text.trim() };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof CommandError) throw error;
    throw new CommandError(
      image
        ? "I couldn't read that image. Send a smaller, valid still image."
        : "I couldn't read this file. Send UTF-8 text or a valid, unencrypted Word document without macros or embedded objects.",
    );
  }
}
