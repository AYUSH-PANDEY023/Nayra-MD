import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { httpError } from "../control/access.js";

const address = (value) => {
  if (typeof value !== "string") return "";
  const mapped = value.replace(/^::ffff:(?=\d+\.)/i, "");
  const family = isIP(mapped);
  if (!family) return "";
  return family === 6
    ? new URL("http://[" + mapped + "]").hostname.slice(1, -1)
    : mapped;
};
const isLoopback = (ip) => ip === "127.0.0.1" || ip === "::1";

export function proxyPeers(value = "") {
  const list = value ? value.split(",").map((ip) => address(ip.trim())) : [];
  if (list.includes("") || list.length > 16)
    throw new Error(
      "TRUST_PROXY_IPS must contain up to 16 individual IP addresses.",
    );
  return new Set(list.length ? list : ["127.0.0.1", "::1"]);
}

export function panelTransport(req, config) {
  const peer = address(req.socket.remoteAddress);
  const loopback = isLoopback(peer);
  const expected = config.panelProxyToken;
  const token = req.headers["x-nayra-proxy-token"];
  const signed =
    Boolean(expected) &&
    typeof token === "string" &&
    /^[a-f0-9]{64}$/.test(token) &&
    timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  const trusted =
    config.trustProxy && (config.trustedProxyPeers?.has(peer) ?? loopback);
  const forwarded = trusted && (expected ? signed : true);
  const secure = Boolean(
    req.socket.encrypted ||
    (forwarded && req.headers["x-forwarded-proto"] === "https"),
  );
  const host = req.headers.host?.toLowerCase();
  const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(
    host ?? "",
  );
  const site = config.panelPublicUrl;
  const local = site ? loopback && localHost && !forwarded : loopback;
  if (site && !local && (!secure || !forwarded || host !== new URL(site).host))
    throw httpError(403, "Open the panel using its configured HTTPS address.");
  const clientIp =
    signed && forwarded ? address(req.headers["x-nayra-client-ip"]) : "";
  return { secure, loopback: local, clientIp: clientIp || peer || "unknown" };
}
