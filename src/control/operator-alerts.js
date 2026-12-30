import { createHmac, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { isPublicAddress, publicUrl } from "../plugins/download.js";

export function operatorAlerts(env, logger) {
  if (!env.OPERATOR_WEBHOOK_URL && !env.OPERATOR_WEBHOOK_SECRET)
    return () => {};
  const url = publicUrl(env.OPERATOR_WEBHOOK_URL);
  const secret = env.OPERATOR_WEBHOOK_SECRET;
  if (typeof secret !== "string" || secret.length < 32)
    throw new Error("Set OPERATOR_WEBHOOK_SECRET to at least 32 characters.");
  let pending = 0;
  return (event, session, metadata = {}) => {
    if (pending >= 16) return;
    pending++;
    const id = randomUUID(),
      timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ id, timestamp, event, session, ...metadata });
    const signature = createHmac("sha256", secret)
      .update(timestamp + "." + body)
      .digest("hex");
    const send = async () => {
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const literal = isIP(host);
      const addresses = literal
        ? [{ address: host, family: literal }]
        : await lookup(host, { all: true });
      if (
        !addresses.length ||
        addresses.some(({ address }) => !isPublicAddress(address))
      )
        throw new Error("Webhook address must be public.");
      const selected = addresses[0];
      await new Promise((resolve, reject) => {
        const req = request(
          url,
          {
            method: "POST",
            signal: AbortSignal.timeout(5000),
            lookup: (_host, flags, callback) =>
              flags.all
                ? callback(null, [selected])
                : callback(null, selected.address, selected.family),
            headers: {
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(body),
              "X-Nayra-Timestamp": timestamp,
              "X-Nayra-Signature": "sha256=" + signature,
            },
          },
          (res) => {
            res.on("error", reject);
            res.destroy();
            if (res.statusCode >= 200 && res.statusCode < 300) resolve();
            else reject(new Error("Webhook rejected event."));
          },
        );
        req.on("error", reject);
        req.end(body);
      });
    };
    void send()
      .catch(() => logger.warn("operator_webhook_delivery_failed"))
      .finally(() => {
        pending--;
      });
  };
}
