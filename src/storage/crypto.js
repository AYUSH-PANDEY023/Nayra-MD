import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  hkdfSync,
} from "node:crypto";

export function recordCodec(hexKey, namespace, serializers = {}) {
  if (!/^[a-f0-9]{64}$/i.test(hexKey ?? ""))
    throw new Error("Invalid encryption key");
  const legacyKey = Buffer.from(hexKey, "hex");
  const key = Buffer.from(
    hkdfSync("sha256", legacyKey, "nayra.auth.v2", namespace, 32),
  );
  return {
    encode(value, recordKey) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(`v2:${namespace}:${recordKey}`));
      const encrypted = Buffer.concat([
        cipher.update(JSON.stringify(value, serializers.replacer)),
        cipher.final(),
      ]);
      return `v2.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${encrypted.toString("base64")}`;
    },
    decode(value, recordKey) {
      const parts = typeof value === "string" ? value.split(".") : [];
      const [version, iv, tag, data] = parts;
      if (
        parts.length !== 4 ||
        !["v1", "v2"].includes(version) ||
        !data ||
        value.length > 4 * 1024 * 1024 ||
        Buffer.from(iv, "base64").length !== 12 ||
        Buffer.from(tag, "base64").length !== 16
      )
        throw new Error("Invalid encrypted record");
      const decipher = createDecipheriv(
        "aes-256-gcm",
        version === "v1" ? legacyKey : key,
        Buffer.from(iv, "base64"),
      );
      decipher.setAAD(
        Buffer.from(
          `${version === "v2" ? "v2:" : ""}${namespace}:${recordKey}`,
        ),
      );
      decipher.setAuthTag(Buffer.from(tag, "base64"));
      return JSON.parse(
        Buffer.concat([
          decipher.update(Buffer.from(data, "base64")),
          decipher.final(),
        ]).toString(),
        serializers.reviver,
      );
    },
  };
}

export function sealedStore(store, config, namespace) {
  const codec = recordCodec(config.authKey, namespace);
  return {
    async get(key) {
      const value = (await store.getMany(namespace, [key]))[key];
      if (value === null) return null;
      if (!/^v[12]\./.test(value))
        throw new Error(
          "Legacy policy requires the migrate-policy CLI command",
        );
      return codec.decode(value, key);
    },
    async set(key, value) {
      const content = codec.encode(value, key);
      if (content.length > 1_048_576)
        throw new Error("Encrypted record is too large");
      await store.setMany(namespace, { [key]: content });
    },
    async delete(key) {
      await store.setMany(namespace, { [key]: null });
    },
  };
}
