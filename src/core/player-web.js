import { CommandError } from "./moderation.js";
import { overlaps } from "./jid.js";

const economyViews = new Set([
  "profile",
  "wallet",
  "cards",
  "deck",
  "market",
  "shop",
  "challenge",
]);
const economyActions = new Set([
  "daily",
  "weekly",
  "hunt",
  "buycard",
  "buy",
  "fishing",
  "claim-weekly",
]);
const pokemonViews = new Set(["party", "pokedex", "pc"]);
const fail = (status, message) => {
  throw Object.assign(new CommandError(message), { status });
};

export async function playerWebRequest(
  dispatcher,
  connected,
  { operation, data, token, csrf },
) {
  if (!connected || dispatcher.stopped)
    fail(503, "Connect this bot to WhatsApp to use the Player Desk.");
  const web = await dispatcher.getPlayerWeb();
  if (operation === "claim") return web.claim(data?.ticket);
  const browser = web.get(token, csrf, operation !== "state");
  if (operation === "logout") {
    web.revoke(token);
    return { ok: true };
  }
  if (!browser.approved) {
    if (operation !== "state")
      fail(403, "Verify this browser in WhatsApp first.");
    return web.pending(browser);
  }
  const { actor, chat, senderIds, senderName } = browser.context;
  const settings = await dispatcher.moderation.read();
  const ids = senderIds ?? [actor];
  const moderator = dispatcher.moderation.isModerator(ids, settings);
  if (
    settings.mode === "self" ||
    (settings.mode === "private" && !moderator) ||
    (!moderator && (!settings.pmEnabled || overlaps(ids, settings.bannedUsers)))
  )
    fail(
      403,
      "This bot's current access policy prevents using the Player Desk.",
    );
  if (operation === "state")
    return { pending: false, csrf: browser.csrf, expires: browser.expires };
  if (!dispatcher.limiter.take("player-web:" + actor, 25, 60_000))
    fail(429, "Too many player requests. Wait one minute.");
  if (
    !data ||
    !/^[a-z0-9-]{16,60}$/.test(data.id ?? "") ||
    !Array.isArray(data.args) ||
    data.args.length > 3 ||
    data.args.some(
      (value) => typeof value !== "string" || !/^[a-z0-9-]{1,48}$/i.test(value),
    )
  )
    fail(400, "Enter valid player action fields.");
  const requested = data.command;
  if (
    !economyViews.has(requested) &&
    !economyActions.has(requested) &&
    !pokemonViews.has(requested)
  )
    fail(400, "That action is unavailable in the Player Desk.");
  const command = requested === "claim-weekly" ? "challenge" : requested;
  const args = requested === "claim-weekly" ? ["claim"] : data.args;
  if (
    (economyViews.has(requested) || pokemonViews.has(requested)) &&
    args.length
  )
    fail(400, "Open the view without extra fields.");
  if (Object.hasOwn(settings.disabledCommands ?? {}, command))
    fail(403, "This command is disabled on the bot.");
  const signal = AbortSignal.timeout(10_000);
  const context = {
    actor,
    chat,
    senderName,
    command,
    args,
    prefix: dispatcher.config.prefix,
    signal,
    withControls: true,
    guide: false,
    requestId: "browser:" + data.id,
    isGroup: false,
    sentAt: dispatcher.now(),
  };
  const engine = pokemonViews.has(command)
    ? await dispatcher.getPokemonGame()
    : await dispatcher.getEconomy();
  const result = await engine.handle(context);
  return { text: typeof result?.text === "string" ? result.text : "" };
}
