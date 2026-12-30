import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export async function acquireLease(config) {
  const owner = randomUUID();
  const ttl = 30_000;
  const id = config.sessionId;
  let lost = false;
  let claim;
  let release;
  let close;
  if (config.dbDriver === "sqlite") {
    const db = new DatabaseSync(config.sqlitePath);
    db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS nayra_leases (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL)",
    );
    const statement = db.prepare(
      "INSERT INTO nayra_leases VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE nayra_leases.expires<? OR nayra_leases.owner=?",
    );
    claim = async () =>
      Number(
        statement.run(id, owner, Date.now() + ttl, Date.now(), owner).changes,
      ) === 1;
    release = async () => {
      db.prepare("DELETE FROM nayra_leases WHERE id=? AND owner=?").run(
        id,
        owner,
      );
    };
    close = async () => db.close();
  } else if (config.dbDriver === "postgres") {
    const { default: pg } = await import("pg");
    const client = new pg.Client({
      connectionString: config.databaseUrl,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
    });
    client.on("error", () => {
      lost = true;
    });
    await client.connect();
    try {
      await client.query(
        "CREATE TABLE IF NOT EXISTS nayra_leases (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires BIGINT NOT NULL)",
      );
    } catch (error) {
      await client.end();
      throw error;
    }
    claim = async () =>
      (
        await client.query(
          "INSERT INTO nayra_leases VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE nayra_leases.expires<$4 OR nayra_leases.owner=$2 RETURNING owner",
          [id, owner, Date.now() + ttl, Date.now()],
        )
      ).rowCount === 1;
    release = async () => {
      await client.query("DELETE FROM nayra_leases WHERE id=$1 AND owner=$2", [
        id,
        owner,
      ]);
    };
    close = async () => client.end();
  } else {
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(config.mongodbUri, {
      maxPoolSize: 1,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 5000,
    });
    await client.connect();
    const collection = client
      .db(config.mongodbDatabase)
      .collection("nayra_leases");
    claim = async () => {
      try {
        await collection.updateOne(
          { _id: id, $or: [{ owner }, { expires: { $lt: Date.now() } }] },
          { $set: { owner, expires: Date.now() + ttl } },
          { upsert: true },
        );
        return true;
      } catch (error) {
        if (error.code === 11000) return false;
        throw error;
      }
    };
    release = async () => {
      await collection.deleteOne({ _id: id, owner });
    };
    close = async () => client.close();
  }
  try {
    if (!(await claim()))
      throw Object.assign(
        new Error("Session already owned by another process"),
        {
          code: "NAYRA_LEASE_HELD",
        },
      );
  } catch (error) {
    await close();
    throw error;
  }
  return {
    async renew() {
      if (lost || !(await claim()))
        throw Object.assign(new Error("Session lease lost"), {
          code: "NAYRA_LEASE_LOST",
        });
    },
    async close() {
      try {
        await release();
      } finally {
        await close();
      }
    },
  };
}
