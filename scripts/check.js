import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

async function checkDirectory(root) {
  // Optional folders, such as the unpublished tests/, are skipped when absent.
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return [];
    },
  );
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) await checkDirectory(path);
    else if (entry.name.endsWith(".js"))
      execFileSync(process.execPath, ["--check", path], { stdio: "inherit" });
    else if (entry.name.endsWith(".json"))
      JSON.parse(await readFile(path, "utf8"));
  }
}
for (const root of [
  "src",
  "scripts",
  "tests",
  "web",
  "site",
  "plugins/builtin",
  "plugins/examples",
])
  await checkDirectory(root);
execFileSync(process.execPath, ["--check", "ecosystem.config.cjs"], {
  stdio: "inherit",
});
const design = await readFile("docs/internal/DESIGN.md", "utf8").catch(
  (error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  },
);
if (design) {
  const css = await readFile("web/styles.css", "utf8");
  const colors = design.match(/colors:\r?\n([\s\S]*?)typography:/)[1];
  for (const [, name, hex] of colors.matchAll(
    /  ([a-z-]+): ['"](#[a-f0-9]{6})['"]/g,
  ))
    assert.ok(
      css.includes(`--color-${name}: ${hex}`),
      `Color token drift: ${name}`,
    );
  for (const [section, prefix, end] of [
    ["rounded", "radius", "spacing"],
    ["spacing", "space", "components"],
  ]) {
    const body = design.match(
      new RegExp(`${section}:\\r?\\n([\\s\\S]*?)${end}:`),
    )[1];
    for (const [, name, value] of body.matchAll(/  ([a-z-]+): ([\d.]+rem)/g))
      assert.ok(
        css.includes(`--${prefix}-${name}: ${value}`),
        `Token drift: ${name}`,
      );
  }
  for (const [, name, family] of design.matchAll(
    /  (display|body|mono):\r?\n    fontFamily: "([^"]+)"/g,
  ))
    assert.ok(
      css.replaceAll('"', "'").includes(`--font-${name}: ${family}`),
      `Font drift: ${name}`,
    );
}
for (const file of [
  "web/app.js",
  "web/solitaire/game.js",
  "web/solitaire/rules.js",
  "site/app.js",
  "site/commands.js",
]) {
  const browserCode = await readFile(file, "utf8");
  assert.ok(
    !/\b(?:localStorage|sessionStorage|innerHTML)\b/.test(browserCode) &&
      !/\b(?:alert|confirm|prompt)\s*\(/.test(browserCode),
    "Browser code must use safe DOM rendering, transient credentials, and app-owned dialogs.",
  );
}
console.log(
  "Syntax, JSON and browser safety checks passed. Local design tokens checked when available. No build step is needed for native ES modules.",
);
