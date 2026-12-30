import {
  mkdir,
  readFile,
  rename,
  writeFile,
  unlink,
  lstat,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  digest,
  MAX_PLUGIN_BYTES,
  PluginError,
  validPluginId,
} from "./manifest.js";

export const releasePath = (root, id) => join(root, ".release-" + id + ".json");
export const versionPath = (root, id, hash) =>
  join(root, `.version-${id}.${hash}.js`);
const hashPattern = /^[a-f0-9]{64}$/;
const readJson = async (path) => {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
};
export async function release(root, id) {
  const value = await readJson(releasePath(root, id));
  if (
    value &&
    (!hashPattern.test(value.active ?? "") ||
      (value.previous !== null && !hashPattern.test(value.previous ?? "")))
  )
    throw new PluginError("Invalid plugin release metadata.");
  return value;
}
export const sourcePath = (root, id, hash) =>
  join(root, ".releases", `${id}.${hash}.json`);
export async function releaseSource(root, id, hash) {
  return (await readJson(sourcePath(root, id, hash)))?.source ?? null;
}
export async function saveSource(root, id, hash, source) {
  if (!source) return;
  const url = new URL(source);
  url.hash = "";
  url.search = "";
  await mkdir(join(root, ".releases"), { recursive: true, mode: 0o700 });
  await atomic(
    sourcePath(root, id, hash),
    JSON.stringify({ source: url.href }),
  );
}
export async function atomic(path, content) {
  const stage = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(stage, content, { flag: "wx", mode: 0o600 });
    await rename(stage, path);
  } finally {
    await unlink(stage).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}
export async function readVersion(path, hash) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > MAX_PLUGIN_BYTES)
    throw new PluginError("Invalid plugin version file.");
  const code = await readFile(path, "utf8");
  if (digest(code) !== hash)
    throw new PluginError("Plugin version checksum mismatch.");
  return code;
}
export async function withReleaseLock(root, id, work) {
  if (!validPluginId(id))
    throw new PluginError("Provide an installed plugin name.");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const path = join(root, ".change-" + id);
  try {
    await writeFile(path, "", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST")
      throw new PluginError(
        "A plugin change is already running. If interrupted, inspect the server before clearing its lock.",
      );
    throw error;
  }
  try {
    return await work();
  } finally {
    await unlink(path);
  }
}
