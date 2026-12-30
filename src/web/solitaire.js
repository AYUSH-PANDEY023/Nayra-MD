import { httpError } from "../control/access.js";

export const solitaireStatic = new Map([
  ["/play/player", ["player/index.html", "text/html; charset=utf-8"]],
  ["/play/player/", ["player/index.html", "text/html; charset=utf-8"]],
  ["/play/player/app.js", ["player/app.js", "text/javascript; charset=utf-8"]],
  ["/play/player/style.css", ["player/style.css", "text/css; charset=utf-8"]],
  ["/play/solitaire/favicon.svg", ["favicon.svg", "image/svg+xml"]],
  ["/play/solitaire", ["solitaire/index.html", "text/html; charset=utf-8"]],
  ["/play/solitaire/", ["solitaire/index.html", "text/html; charset=utf-8"]],
  [
    "/play/solitaire/game.js",
    ["solitaire/game.js", "text/javascript; charset=utf-8"],
  ],
  [
    "/play/solitaire/game.css",
    ["solitaire/game.css", "text/css; charset=utf-8"],
  ],
  ["/play/solitaire/theme.css", ["styles.css", "text/css; charset=utf-8"]],
]);
export async function solitaireApi({
  req,
  res,
  url,
  manager,
  body,
  json,
  secure,
  loopback,
  limiter,
  clientIp,
}) {
  if (!secure && !loopback)
    throw httpError(
      403,
      url.pathname.startsWith("/play/solitaire/")
        ? "Use HTTPS for Solitaire touch play."
        : "Use HTTPS for player access.",
    );
  const match =
    /^\/play\/(solitaire|player)\/api\/([a-z0-9][a-z0-9-]{0,31})\/(claim|state|action|logout)$/.exec(
      url.pathname,
    );
  if (!match) throw httpError(404, "Game endpoint not found.");
  const [, surface, session, operation] = match;
  if (req.method !== (operation === "state" ? "GET" : "POST"))
    throw httpError(405, "Unsupported game request.");
  if (
    req.method === "POST" &&
    req.headers.origin !== `${secure ? "https" : "http"}://${req.headers.host}`
  )
    throw httpError(403, "Open Solitaire from its own play page.");
  if (
    operation === "claim" &&
    !limiter.take("play-claim:" + clientIp, 20, 60_000)
  )
    throw httpError(429, "Too many play links opened. Wait one minute.");
  const cookie = new RegExp(
    "(?:^|;\\s*)nayra_" + surface + "=([A-Za-z0-9_-]{43})(?:;|$)",
  ).exec(req.headers.cookie ?? "")?.[1];
  if (operation !== "claim" && !cookie)
    throw httpError(401, "Open a fresh Solitaire play link from WhatsApp.");
  const data = operation === "state" ? {} : await body(req, 2048);
  const result = await manager.request(
    session,
    surface + "-web",
    { operation, data, token: cookie, csrf: req.headers["x-game-csrf"] },
    15_000,
  );
  if (operation === "claim" || operation === "logout") {
    if (
      operation === "claim" &&
      !/^[A-Za-z0-9_-]{43}$/.test(result.token ?? "")
    )
      throw new Error("Invalid game browser token");
    res.setHeader(
      "Set-Cookie",
      `nayra_${surface}=${operation === "claim" ? result.token : ""}; HttpOnly; SameSite=Strict; Path=/play/${surface}/api/${session}/${secure ? "; Secure" : ""}; Max-Age=${operation === "claim" ? 14400 : 0}`,
    );
  }
  const { token, ...publicResult } = result;
  return json(200, publicResult);
}
