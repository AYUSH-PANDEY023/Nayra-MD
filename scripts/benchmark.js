import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PluginRegistry } from "../src/plugins/registry.js";
import { digest } from "../src/plugins/manifest.js";
import { BoundedCache } from "../src/core/cache.js";
import { RateLimiter } from "../src/core/limiter.js";

const directory = await mkdtemp(join(tmpdir(), "nayra-bench-"));
try {
  const root = join(directory, "installed");
  await mkdir(root);
  await writeFile(join(directory, "package.json"), '{"type":"module"}');
  await Promise.all(
    Array.from({ length: 300 }, async (_, index) => {
      const id = `bench-${index}`;
      const code = `export default {name:"${id}",commands:["bench${index}"],async run(){}};`;
      await writeFile(join(root, `${id}.${digest(code)}.js`), code);
    }),
  );
  global.gc?.();
  const before = process.memoryUsage();
  const start = performance.now();
  const registry = new PluginRegistry([root]);
  await registry.scan();
  const scanMs = performance.now() - start;
  assert.equal(registry.plugins.size, 300);
  assert.equal(registry.loadedHashes.size, 0);
  const cache = new BoundedCache(4096, 120_000);
  const limiter = new RateLimiter({ maxKeys: 10_000 });
  const dispatchStart = performance.now();
  for (let index = 0; index < 100_000; index++) {
    assert.ok(registry.find(`bench${index % 300}`));
    cache.set(`message${index}`, true);
    limiter.take(`sender${index % 1000}`, 8, 30_000);
  }
  const dispatchMs = performance.now() - dispatchStart;
  await (
    await registry.handler(registry.find("bench0").plugin)
  )();
  assert.equal(registry.loadedHashes.size, 1);
  assert.equal(cache.size, 4096);
  assert.equal(limiter.entries.size, 1000);
  global.gc?.();
  console.log(
    JSON.stringify(
      {
        kind: "synthetic-registry-and-core-only",
        registeredPlugins: registry.plugins.size,
        loadedModules: registry.loadedHashes.size,
        registryScanMs: Math.round(scanMs),
        iterations: 100_000,
        dispatchAndCacheMs: Math.round(dispatchMs),
        cacheEntries: cache.size,
        rateBuckets: limiter.entries.size,
        heapDeltaMiB: Number(
          (
            (process.memoryUsage().heapUsed - before.heapUsed) /
            1024 /
            1024
          ).toFixed(2),
        ),
        rssMiB: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(2)),
      },
      null,
      2,
    ),
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
