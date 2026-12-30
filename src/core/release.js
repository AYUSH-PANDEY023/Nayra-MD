import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { httpJson } from "./http.js";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const repo = "FantoX/Nayra-MD";
const api = `https://api.github.com/repos/${repo}`;
const sha = /^[0-9a-f]{40}$/;
const tag = /^v(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;

function compare(a, b) {
  const left = a.slice(1).split(".").map(Number);
  const right = b.slice(1).split(".").map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

export async function localBuild(directory = root) {
  try {
    if (await stat(join(directory, ".git")).catch(() => null)) {
      const { stdout } = await exec(
        "git",
        ["log", "-1", "--no-show-signature", "--format=%H%n%D"],
        { cwd: directory, timeout: 2000, windowsHide: true, maxBuffer: 65536 },
      );
      const [commit, refs = ""] = stdout.split(/\r?\n/);
      const [version] = refs
        .split(", ")
        .filter((ref) => ref.startsWith("tag: "))
        .map((ref) => ref.slice(5))
        .filter((ref) => tag.test(ref))
        .sort((a, b) => compare(b, a));
      if (sha.test(commit)) return { commit, version };
    } else {
      const stamp = (await readFile(join(directory, "VERSION"), "utf8")).trim();
      if (sha.test(stamp)) return { commit: stamp };
      const [version, commit] = stamp.split(" ");
      if (tag.test(version) && sha.test(commit)) return { version, commit };
    }
  } catch {}
  return {};
}

export async function checkRelease(build, token, request = httpJson) {
  if (!build.commit)
    return { event: "release_skipped", reason: "unknown_local_build" };
  const options = {
    headers: {
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(5000),
    max: 1_048_576,
  };
  try {
    const release = await request(`${api}/releases/latest`, options);
    const latest = release?.tag_name;
    if (
      typeof latest !== "string" ||
      !tag.test(latest) ||
      release.draft ||
      release.prerelease
    )
      return { event: "release_skipped", reason: "unknown_release" };
    if (release.target_commitish === build.commit || latest === build.version)
      return { event: "release_current", latest };
    if (build.version)
      return {
        event:
          compare(latest, build.version) > 0
            ? "release_available"
            : "release_ahead",
        latest,
      };
    const result = await request(
      `${api}/compare/${build.commit}...${latest}?per_page=1`,
      options,
    );
    const event = {
      identical: "release_current",
      ahead: "release_available",
      behind: "release_ahead",
    }[result?.status];
    return typeof event === "string"
      ? { event, latest }
      : { event: "release_skipped", reason: "different_history" };
  } catch (error) {
    const reason =
      {
        401: "access_denied",
        403: "access_or_rate_limit",
        404: "private_or_no_release",
        429: "rate_limited",
      }[error?.status] ?? "github_unavailable";
    return { event: "release_skipped", reason };
  }
}
