import { BufferJSON, initAuthCreds, proto } from "@whiskeysockets/baileys";
import { recordCodec } from "./crypto.js";
export { sealedStore } from "./crypto.js";

export const authCodec = (key, namespace) =>
  recordCodec(key, namespace, BufferJSON);

export async function createAuthState(store, config, onError = () => {}) {
  const namespace = `${config.sessionId}:auth`;
  const codec = authCodec(config.authKey, namespace);
  const records = await store.getMany(namespace, ["creds", "meta"]);
  const saved = records.creds;
  const creds = saved === null ? initAuthCreds() : codec.decode(saved, "creds");
  let pending = Promise.resolve();
  let writeError;
  let lastSavedAt =
    records.meta === null ? null : codec.decode(records.meta, "meta").savedAt;
  const write = (entries) => {
    const task = pending.then(() => {
      if (writeError) throw writeError;
      return store.setMany(namespace, entries);
    });
    pending = task.catch((error) => {
      writeError = error;
      onError(error);
    });
    return task;
  };
  return {
    state: {
      creds,
      keys: {
        async get(type, ids) {
          await pending;
          if (writeError) throw writeError;
          const names = ids.map((id) => `${type}:${id}`);
          const records = await store.getMany(namespace, names);
          const result = {};
          for (let index = 0; index < ids.length; index++) {
            const value = records[names[index]];
            if (value !== null) {
              const decoded = codec.decode(value, names[index]);
              result[ids[index]] =
                type === "app-state-sync-key"
                  ? proto.Message.AppStateSyncKeyData.fromObject(decoded)
                  : decoded;
            }
          }
          return result;
        },
        set(data) {
          const records = {};
          for (const [type, values] of Object.entries(data))
            for (const [id, value] of Object.entries(values)) {
              const name = `${type}:${id}`;
              records[name] = value == null ? null : codec.encode(value, name);
            }
          return write(records);
        },
      },
    },
    loaded: saved !== null,
    get lastSavedAt() {
      return lastSavedAt;
    },
    saveCreds: async () => {
      const savedAt = new Date().toISOString();
      await write({
        creds: codec.encode(creds, "creds"),
        meta: codec.encode({ savedAt }, "meta"),
      });
      lastSavedAt = savedAt;
    },
    async flush() {
      await pending;
      if (writeError) throw writeError;
    },
  };
}
