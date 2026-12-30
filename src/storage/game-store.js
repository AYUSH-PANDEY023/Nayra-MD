import { recordCodec } from "./crypto.js";

export const receiptText = (text) =>
  text.length <= 512
    ? text
    : `${text.slice(0, 400)}\nAlready processed. Request current status for the full view.`;

export class GameStore {
  constructor(store, config, scope = "pokemon") {
    this.store = store;
    this.namespace = `${config.sessionId}:${scope}`;
    this.codec = recordCodec(config.authKey, this.namespace);
    this.pending = Promise.resolve();
  }
  transaction(work, signal) {
    const task = this.pending.then(async () => {
      const read = async (key) => {
        const value = (await this.store.getMany(this.namespace, [key]))[key];
        return value === null ? null : this.codec.decode(value, key);
      };
      const journal = await read("journal");
      if (journal) {
        await this.store.setMany(this.namespace, journal);
        await this.store.setMany(this.namespace, { journal: null });
      }
      signal?.throwIfAborted();
      const changes = new Map();
      const loaded = new Map();
      const result = await work({
        get: async (key) => {
          if (changes.has(key)) return changes.get(key);
          if (!loaded.has(key)) loaded.set(key, await read(key));
          return loaded.get(key);
        },
        set: (key, value) => changes.set(key, value),
        page: async (after = "", limit = 100) => {
          if (!Number.isInteger(limit) || limit < 1 || limit > 100)
            throw new Error("Invalid game page limit");
          const rows = await this.store.list(this.namespace, {
            prefix: "p:",
            after,
            limit,
          });
          return rows.map(({ key, value }) => ({
            key,
            value: changes.has(key)
              ? changes.get(key)
              : this.codec.decode(value, key),
          }));
        },
      });
      signal?.throwIfAborted();
      if (changes.size) {
        const entries = Object.fromEntries(
          [...changes].map(([key, value]) => [
            key,
            value === null ? null : this.codec.encode(value, key),
          ]),
        );
        const encoded = this.codec.encode(entries, "journal");
        if (encoded.length > 1_048_576)
          throw new Error("Game transaction exceeds the storage limit");
        await this.store.setMany(this.namespace, { journal: encoded });
        await this.store.setMany(this.namespace, entries);
        await this.store.setMany(this.namespace, { journal: null });
      }
      return result;
    });
    this.pending = task.catch(() => {});
    return task;
  }
}
