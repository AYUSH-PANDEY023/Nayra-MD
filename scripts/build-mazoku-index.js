import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const input = process.argv[2];
if (!input)
  throw new Error(
    "Usage: node scripts/build-mazoku-index.js <Mazuko cards.json>",
  );
const rows = JSON.parse(await readFile(input, "utf8"));
const pools = { C: [], R: [], SR: [], SSR: [], UR: [], S: [] };
const ids = new Set();
for (const { url, tier, type } of rows) {
  const id =
    /^https:\/\/mazoku\.cc\/card\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
      .exec(url)?.[1]
      ?.toLowerCase();
  if (
    !id ||
    ids.has(id) ||
    !["C", "R", "SR", "SSR", "UR"].includes(tier) ||
    !["regular", "special"].includes(type)
  )
    throw new Error(`Invalid or duplicate Mazoku card at row ${ids.size + 1}`);
  ids.add(id);
  pools[type === "special" ? "S" : tier].push(id);
}
for (const pool of Object.values(pools)) {
  if (!pool.length) throw new Error("An indexed Mazoku tier is empty");
  pool.sort();
}
await writeFile(
  new URL("../assets/mazoku-index.json.gz", import.meta.url),
  gzipSync(JSON.stringify(pools), { level: 9 }),
);
console.log(`Indexed ${ids.size} Mazoku card IDs.`);
