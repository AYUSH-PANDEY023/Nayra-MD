import { httpJson } from "../core/http.js";
import { logText } from "../logger.js";
import { CommandError } from "../core/moderation.js";
import { named } from "../core/pick.js";
import { code, medal, panel, row as line, tips } from "./format.js";

const site = "https://site.api.espn.com/apis/site/v2/sports/soccer/";
const leagues = {
  epl: "eng.1",
  laliga: "esp.1",
  bundesliga: "ger.1",
  seriea: "ita.1",
  ligue1: "fra.1",
  ucl: "uefa.champions",
  worldcup: "fifa.world",
};
const LEAGUE_NAMES = {
  epl: "Premier League",
  laliga: "LaLiga",
  bundesliga: "Bundesliga",
  seriea: "Serie A",
  ligue1: "Ligue 1",
  ucl: "Champions League",
  worldcup: "World Cup",
};
const isEvent = (value) => /^\d{5,12}$/.test(value ?? "");
const fail = (text) => {
  throw new CommandError(text);
};
const plural = (count, word) => `${count} ${word}${count === "1" ? "" : "s"}`;
const amountText = (amount) => `${amount.toLocaleString("en-US")} NCR`;

function matchSummary(event) {
  const competition = event.competitions?.[0] ?? event;
  const [home, away] = ["home", "away"].map((side) =>
    competition.competitors?.find((team) => team.homeAway === side),
  );
  if (!home || !away || !isEvent(competition.id ?? event.id)) return null;
  const status = competition.status?.type ?? event.status?.type;
  const homeScore = /^\d{1,2}$/.test(home.score ?? "")
    ? Number(home.score)
    : null;
  const awayScore = /^\d{1,2}$/.test(away.score ?? "")
    ? Number(away.score)
    : null;
  return {
    id: competition.id ?? event.id,
    starts: Date.parse(competition.date ?? event.date),
    home: logText(home.team?.displayName, 55),
    away: logText(away.team?.displayName, 55),
    timed: competition.timeValid !== false,
    details: logText(status?.shortDetail, 70),
    status: status?.state,
    completed: status?.completed === true,
    cancelled: [
      "STATUS_CANCELED",
      "STATUS_CANCELLED",
      "STATUS_POSTPONED",
      "STATUS_ABANDONED",
    ].includes(status?.name),
    homeScore,
    awayScore,
  };
}

async function provider(league, page, signal, params = {}) {
  const url = new URL(`${league}/${page}`, site);
  url.search = new URLSearchParams(params);
  try {
    return await httpJson(url.href, { signal, max: 524_288 });
  } catch {
    signal.throwIfAborted();
    fail("Football data is unavailable right now. Try again shortly.");
  }
}

async function match(league, event, signal) {
  const data = await provider(league, "summary", signal, { event });
  const item = matchSummary(data.header ?? {});
  if (!item || String(item.id) !== event)
    fail("Could not verify that match with the score provider.");
  return item;
}

const STATES = [
  ["in", "🔴 *Live*"],
  ["pre", "🕒 *Upcoming*"],
  ["post", "✅ *Finished*"],
];

// Fixtures under Live, Upcoming and Finished, in the order they are shown.
async function fixtures(league, date, signal) {
  const data = await provider(
    league,
    "scoreboard",
    signal,
    date ? { dates: date, limit: "25" } : { limit: "25" },
  );
  if (!Array.isArray(data.events))
    fail("The score provider did not return a fixture list.");
  const rows = data.events.slice(0, 12).map(matchSummary).filter(Boolean);
  const order = (row) => {
    const place = STATES.findIndex(([state]) => state === row.status);
    return place < 0 ? STATES.length : place;
  };
  return rows.sort((a, b) => order(a) - order(b));
}

export async function scores(league, date, signal) {
  return scoreboard(league, await fixtures(league, date, signal));
}

function scoreboard(league, rows, ...notes) {
  const name = Object.keys(leagues).find((key) => leagues[key] === league);
  return panel(
    [
      `⚽ *${LEAGUE_NAMES[name].toUpperCase()}*`,
      "_Fixtures and scores · ESPN_",
    ],
    ...rows.flatMap((row, i) => {
      const heading = STATES.find(([state]) => state === row.status)?.[1];
      const first = rows[i - 1]?.status !== row.status;
      return [first && heading, `${i + 1}. ${formatMatch(row)}`];
    }),
    !rows.length && "_No fixtures found._",
    ...notes,
  );
}

function formatMatch(row) {
  const played = row.homeScore !== null && row.awayScore !== null;
  const score =
    played && row.status !== "pre"
      ? ` ${row.homeScore}–${row.awayScore} `
      : " vs ";
  return `*${row.home}${score}${row.away}*\n     ${kickoff(row) || row.details || "Status unavailable"}`;
}

// The feed only says "Scheduled" for a match that is still to come.
function kickoff(row) {
  if (row.status !== "pre" || row.cancelled || !Number.isFinite(row.starts))
    return "";
  const day = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(row.timed ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "UTC",
  }).format(row.starts);
  return `🕒 ${day}${row.timed ? " UTC" : ", time to be confirmed"}`;
}

export async function worldCup({
  command,
  text,
  prefix,
  signal,
  reply,
  show: clip,
}) {
  const show = (words, options) =>
    clip ? clip("football", words, options) : reply(words);
  if (command === "worldcup" && /^(stadiums|venues)$/i.test(text))
    return show(
      panel(
        "🏟️ *WORLD CUP 2026 VENUES*",
        "🇨🇦 *Canada*\nToronto · Vancouver",
        "🇲🇽 *Mexico*\nGuadalajara · Mexico City · Monterrey",
        "🇺🇸 *United States*\nAtlanta · Boston · Dallas · Houston · Kansas City · Los Angeles · Miami · New York/New Jersey · Philadelphia · San Francisco Bay Area · Seattle",
        "🔗 https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026/articles/watch-host-cities-2026-world-cup-video",
      ),
    );
  if (command === "bundesliga")
    return show(await scores(leagues.bundesliga, "", signal));
  if (command === "wcmatch") {
    if (isEvent(text) && text.length !== 8)
      return show(
        panel(
          "⚽ *WORLD CUP MATCH*",
          formatMatch(await match(leagues.worldcup, text, signal)),
        ),
      );
    const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    const date = text === "today" ? today : text;
    if (date && !/^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(date))
      return reply(
        `Use ${prefix}wcmatch today, or a date such as ${prefix}wcmatch 20260614.`,
      );
    return show(await scores(leagues.worldcup, date, signal));
  }
  let result;
  try {
    result = await httpJson(
      "https://site.api.espn.com/apis/v2/sports/soccer/fifa.world/standings?season=2026",
      { signal, max: 524_288 },
    );
  } catch {
    signal.throwIfAborted();
    fail("World Cup standings are unavailable right now.");
  }
  if (!Array.isArray(result.children))
    fail("World Cup standings are unavailable right now.");
  const groups = result.children.filter(
    (group) =>
      /^Group [A-L]$/.test(group?.name ?? "") &&
      Array.isArray(group?.standings?.entries),
  );
  const name = (row) => logText(row.team?.displayName, 55);
  const stat = (row, key) =>
    row.stats?.find((item) => item.name === key)?.displayValue ?? "–";
  // Best team first, in ESPN's own order.
  const number = (row, key) => {
    const value = Number(stat(row, key));
    return Number.isFinite(value) ? value : 0;
  };
  const ranked = (group) =>
    [...group.standings.entries].sort(
      (a, b) =>
        number(a, "rank") - number(b, "rank") ||
        number(b, "points") - number(a, "points") ||
        number(b, "pointDifferential") - number(a, "pointDifferential"),
    );
  if (command === "worldcup")
    return show(
      panel(
        ["🏆 *FIFA WORLD CUP 2026*", "_Groups and teams · ESPN_"],
        ...groups.map(
          (group) => `*${group.name}*\n${ranked(group).map(name).join(" · ")}`,
        ),
        tips(
          prefix,
          "wcgroup A",
          "wcteam <name>",
          "wcmatch <today or YYYYMMDD>",
        ),
      ),
      {
        buttons: [
          { text: "Group A table", command: "wcgroup a" },
          { text: "Today's matches", command: "wcmatch today" },
        ],
      },
    );
  if (command === "wcgroup") {
    const group = groups.find(
      (item) => item.name === `Group ${text.toUpperCase()}`,
    );
    if (!group) return reply(`Use ${prefix}wcgroup <A–L>.`);
    return show(
      panel(
        [`🏆 *${group.name.toUpperCase()}*`, "_World Cup 2026 · ESPN_"],
        ranked(group).map(
          (row, i) =>
            `${medal(i)} *${name(row)}* · ${plural(stat(row, "points"), "point")} · GD ${stat(row, "pointDifferential")}`,
        ),
        tips(prefix, "wcteam <name>", "worldcup"),
      ),
    );
  }
  for (const group of groups) {
    const row = group.standings.entries.find((entry) =>
      [name(entry), entry.team?.abbreviation].some(
        (value) => value?.toLowerCase() === text.toLowerCase(),
      ),
    );
    if (row)
      return show(
        panel(
          [
            `⚽ *${name(row).toUpperCase()}*`,
            `_World Cup 2026 · ${group.name}_`,
          ],
          [
            line(
              "🏅",
              "Place",
              `${ranked(group).indexOf(row) + 1} of ${ranked(group).length}`,
            ),
            line("🎯", "Points", stat(row, "points")),
            line(
              "📊",
              "Record",
              `${plural(stat(row, "wins"), "win")} · ${plural(stat(row, "ties"), "draw")} · ${stat(row, "losses")} ${stat(row, "losses") === "1" ? "loss" : "losses"}`,
            ),
            line("🥅", "Goal difference", stat(row, "pointDifferential")),
          ],
        ),
        {
          buttons: [
            {
              text: `${group.name} table`,
              command: `wcgroup ${group.name.slice(-1).toLowerCase()}`,
            },
          ],
        },
      );
  }
  return reply(
    `No team matched. Use ${prefix}worldcup for team names, then ${prefix}wcteam <name or FIFA code>.`,
  );
}

export async function footballBet(
  player,
  { args, prefix, now, signal },
  { debit, reward },
) {
  const [action = "help", league, chosen, ...rest] = args.map((value) =>
    value.toLowerCase(),
  );
  const usage = panel(
    [
      `See the matches: ${code(prefix, "football scores <league>")}`,
      `Place a wager: ${code(prefix, "football bet <league> <match number> <home, draw or away> <10–1000>")}`,
      `Collect it: ${code(prefix, "football claim")}`,
    ],
    `Leagues: ${Object.keys(leagues).join(", ")}`,
  );
  if (action === "help")
    return panel(
      ["⚽ *FOOTBALL*", "_Scores and friendly wagers with game credits (NCR)_"],
      [
        "📋 *Scores*",
        `\`${prefix}football scores <league>\``,
        `_Leagues: ${Object.keys(leagues).join(", ")}_`,
      ],
      [
        "🎯 *Wager*",
        `\`${prefix}football bet <league> <match number> <home, draw or away> <10–1000>\``,
        `\`${prefix}football claim\` after the match`,
        "_You can type the team's name instead of home or away._",
      ],
      "_One wager at a time, placed before kickoff. A correct result returns twice the stake. Equal scores settle as a draw._",
    );
  if (action === "scores") {
    if (!Object.hasOwn(leagues, league) || args.length !== 2) return usage;
    const rows = await fixtures(leagues[league], "", signal);
    // Remembered, so a number means the match this player saw next to it.
    player.footballList = { league, ids: rows.map((row) => String(row.id)) };
    const open = rows.findIndex((row) => row.status === "pre");
    return scoreboard(
      leagues[league],
      rows,
      open >= 0 &&
        `🎯 Wager on an upcoming match by its number, for example ${code(prefix, `football bet ${league} ${open + 1} home 100`)}`,
    );
  }
  if (action === "bet") {
    const rawAmount = rest.at(-1),
      side = rest.slice(0, -1).join(" ");
    if (
      !Object.hasOwn(leagues, league) ||
      !/^#?\d{1,12}$/.test(chosen ?? "") ||
      !side ||
      !/^\d{1,6}$/.test(rawAmount ?? "")
    )
      return usage;
    const amount = Number(rawAmount);
    if (amount < 10 || amount > 1000) fail("A wager is 10–1,000 NCR.");
    if (player.footballBet)
      fail(`Settle your current wager with ${prefix}football claim first.`);
    const number = chosen.replace("#", "");
    const list = player.footballList;
    const event = isEvent(number)
      ? number
      : list?.league === league
        ? list.ids[number - 1]
        : undefined;
    if (!event)
      fail(
        `Get the match numbers first with ${prefix}football scores ${league}, then wager by number.`,
      );
    const fixture = await match(leagues[league], event, signal);
    const teams = named(["home", "away"], side, (key) => fixture[key]);
    const pick = ["home", "draw", "away"].includes(side)
      ? side
      : teams.length === 1
        ? teams[0]
        : fail(
            `Pick home (${fixture.home}), draw or away (${fixture.away}) for that match.`,
          );
    if (
      fixture.status !== "pre" ||
      fixture.cancelled ||
      !Number.isFinite(fixture.starts) ||
      fixture.starts <= now
    )
      fail("The fixture is closed for wagers.");
    debit(player, amount);
    player.footballBet = {
      league,
      event,
      pick,
      amount,
      starts: fixture.starts,
    };
    return panel(
      "⚽ *WAGER PLACED*",
      formatMatch(fixture),
      [
        line("🎯", "Pick", pick === "draw" ? "a draw" : fixture[pick]),
        line("💵", "Stake", amountText(amount)),
        line("🏆", "Win", amountText(amount * 2)),
      ],
      `${tips(prefix, "football claim")} after the match`,
    );
  }
  if (action !== "claim" || args.length !== 1) return usage;
  const bet = player.footballBet;
  if (!bet) fail("You have no open football wager.");
  const expired = now >= bet.starts + 7 * 86_400_000;
  let fixture;
  try {
    fixture = await match(leagues[bet.league], bet.event, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (!expired) throw error;
  }
  const result =
    fixture?.completed &&
    fixture.homeScore !== null &&
    fixture.awayScore !== null
      ? fixture.homeScore === fixture.awayScore
        ? "draw"
        : fixture.homeScore > fixture.awayScore
          ? "home"
          : "away"
      : null;
  const voided = fixture?.cancelled || (!result && expired);
  if (!result && !voided) fail("The official result is still pending.");
  const payout = voided ? bet.amount : result === bet.pick ? bet.amount * 2 : 0;
  if (payout) reward(payout);
  delete player.footballBet;
  return voided
    ? panel("⚽ *WAGER VOIDED*", line("↩️", "Returned", amountText(payout)))
    : panel(payout ? "🏆 *WAGER WON*" : "⚽ *WAGER LOST*", [
        line("🏁", "Result", result),
        line("🎯", "Your pick", bet.pick),
        payout
          ? line("💰", "Payout", amountText(payout))
          : line("💸", "Lost", amountText(bet.amount)),
      ]);
}
