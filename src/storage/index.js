import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { recordCodec } from "./crypto.js";

export async function openStore(config) {
  if (config.dbDriver === "sqlite") {
    const { DatabaseSync } = await import("node:sqlite");
    await mkdir(dirname(config.sqlitePath), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(config.sqlitePath);
    db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS nayra_kv (namespace TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(namespace,key))",
    );
    const get = db.prepare(
      "SELECT value FROM nayra_kv WHERE namespace=? AND key=?",
    );
    const put = db.prepare(
      "INSERT INTO nayra_kv VALUES(?,?,?) ON CONFLICT(namespace,key) DO UPDATE SET value=excluded.value",
    );
    const del = db.prepare("DELETE FROM nayra_kv WHERE namespace=? AND key=?");
    const listing = db.prepare(
      "SELECT key,value FROM nayra_kv WHERE namespace=? AND key>? AND substr(key,1,length(?))=? ORDER BY key LIMIT ?",
    );
    return {
      async list(namespace, { after = "", prefix = "", limit = 250 } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
          throw new Error("Invalid page limit");
        return listing.all(namespace, after, prefix, prefix, limit);
      },
      async getMany(namespace, keys) {
        return Object.fromEntries(
          keys.map((key) => [key, get.get(namespace, key)?.value ?? null]),
        );
      },
      async setMany(namespace, entries) {
        db.exec("BEGIN IMMEDIATE");
        try {
          for (const [key, value] of Object.entries(entries)) {
            if (value === null) del.run(namespace, key);
            else put.run(namespace, key, value);
          }
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
      async close() {
        db.close();
      },
    };
  }
  if (config.dbDriver === "postgres") {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 4,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
      idleTimeoutMillis: 30_000,
    });
    try {
      await pool.query(
        "CREATE TABLE IF NOT EXISTS nayra_kv (namespace TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(namespace,key))",
      );
    } catch (error) {
      await pool.end();
      throw error;
    }
    return {
      async list(namespace, { after = "", prefix = "", limit = 250 } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
          throw new Error("Invalid page limit");
        const { rows } = await pool.query(
          "SELECT key,value FROM nayra_kv WHERE namespace=$1 AND key>$2 AND left(key,length($3))=$3 ORDER BY key LIMIT $4",
          [namespace, after, prefix, limit],
        );
        return rows;
      },
      onError(handler) {
        pool.on("error", handler);
      },
      async getMany(namespace, keys) {
        if (!keys.length) return {};
        const { rows } = await pool.query(
          "SELECT key,value FROM nayra_kv WHERE namespace=$1 AND key=ANY($2::text[])",
          [namespace, keys],
        );
        return {
          ...Object.fromEntries(keys.map((key) => [key, null])),
          ...Object.fromEntries(rows.map((row) => [row.key, row.value])),
        };
      },
      async setMany(namespace, entries) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          for (const [key, value] of Object.entries(entries)) {
            if (value === null)
              await client.query(
                "DELETE FROM nayra_kv WHERE namespace=$1 AND key=$2",
                [namespace, key],
              );
            else
              await client.query(
                "INSERT INTO nayra_kv VALUES($1,$2,$3) ON CONFLICT(namespace,key) DO UPDATE SET value=excluded.value",
                [namespace, key, value],
              );
          }
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }
  if (config.dbDriver !== "mongodb")
    throw new Error("Unsupported database driver");
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(config.mongodbUri, {
    maxPoolSize: 4,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 5000,
  });
  try {
    await client.connect();
    const collection = client.db(config.mongodbDatabase).collection("nayra_kv");
    await collection.createIndex({ namespace: 1, key: 1 }, { unique: true });
    return {
      async list(namespace, { after = "", prefix = "", limit = 250 } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
          throw new Error("Invalid page limit");
        return collection
          .find(
            {
              namespace,
              key: {
                $gt: after,
                $regex: `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
              },
            },
            { projection: { _id: 0, key: 1, value: 1 } },
          )
          .sort({ key: 1 })
          .limit(limit)
          .toArray();
      },
      async getMany(namespace, keys) {
        if (!keys.length) return {};
        const rows = await collection
          .find(
            { namespace, key: { $in: keys } },
            { projection: { key: 1, value: 1 } },
          )
          .toArray();
        return {
          ...Object.fromEntries(keys.map((key) => [key, null])),
          ...Object.fromEntries(rows.map((row) => [row.key, row.value])),
        };
      },
      async setMany(namespace, entries) {
        const operations = Object.entries(entries).map(([key, value]) =>
          value === null
            ? { deleteOne: { filter: { namespace, key } } }
            : {
                updateOne: {
                  filter: { namespace, key },
                  update: { $set: { value } },
                  upsert: true,
                },
              },
        );
        if (operations.length)
          await collection.bulkWrite(operations, { ordered: true });
      },
      async close() {
        await client.close();
      },
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}

export function pluginStore(store, sessionId, pluginId, authKey) {
  const namespace = `${sessionId}:plugin:${pluginId}`;
  const codec = recordCodec(authKey, namespace);
  const checkKey = (key) => {
    if (typeof key !== "string" || !key.length || key.length > 256)
      throw new Error("Invalid storage key");
  };
  return Object.freeze({
    async get(key) {
      checkKey(key);
      const value = (await store.getMany(namespace, [key]))[key];
      if (value === null) return null;
      // Values written by older versions are plain JSON. New writes are
      // encrypted with the deployment key and bound to their record key.
      const encoded = /^v[12]\./.test(value) ? codec.decode(value, key) : value;
      if (typeof encoded !== "string") throw new Error("Invalid plugin record");
      return JSON.parse(encoded);
    },
    async set(key, value) {
      checkKey(key);
      const encoded = JSON.stringify(value);
      if (encoded === undefined || Buffer.byteLength(encoded) > 65_536)
        throw new Error("Plugin values must be JSON up to 64 KiB");
      const encrypted = codec.encode(encoded, key);
      if (encrypted.length > 1_048_576)
        throw new Error("Encrypted plugin record is too large");
      await store.setMany(namespace, { [key]: encrypted });
    },
    async delete(key) {
      checkKey(key);
      await store.setMany(namespace, { [key]: null });
    },
  });
}
