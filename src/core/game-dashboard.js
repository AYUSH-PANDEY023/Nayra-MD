import { createHmac } from "node:crypto";
import { contactIds, displayName, overlaps, resolveIds } from "./identity.js";
import {
  rankingGroup,
  rankingPeriod,
  rankingWeek,
  rankingWeeks,
} from "./group-rankings.js";

export function dashboardLabel(config, actor, name, kind = "Player") {
  const label = displayName(name)
    .replace(/(?:\+?\d[\s().-]*){7,}/g, "")
    .trim();
  if (label) return label;
  const tag = createHmac("sha256", config.authKey)
    .update(`dashboard:${config.sessionId}:${actor}`)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
  return `${kind} ${tag}`;
}
const bad = (status, message) => Object.assign(new Error(message), { status });

export async function gameDashboard(dispatcher, socket, chat, offset) {
  if (
    !rankingGroup(chat) ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset >= rankingWeeks
  )
    throw bad(400, "Choose a WhatsApp group and one of the available weeks.");
  if (!socket?.user)
    throw bad(409, "Connect this bot to view its group games.");
  const signal = AbortSignal.timeout(15_000);
  const meta = await socket.groupMetadata(chat);
  signal.throwIfAborted();
  const self = await resolveIds(socket, contactIds(socket.user));
  if (
    meta.id !== chat ||
    !meta.participants?.some((member) => overlaps(contactIds(member), self))
  )
    throw bad(404, "This bot does not belong to that group.");
  const { config, usage, contactNames } = dispatcher;
  const week = rankingWeek(dispatcher.now()) - offset;
  const [boards, pokemon, solitaire, activity] = await Promise.all([
    dispatcher.getBoardGames().then((game) => game.activeMatches(chat, signal)),
    dispatcher
      .getPokemonGame()
      .then((game) => game.dashboard(chat, week, signal)),
    dispatcher
      .getSolitaire()
      .then((game) => game.dashboardRankings(chat, week, signal)),
    usage.groupPlayers(chat, week),
  ]);
  const names = new Map();
  for (const member of meta.participants) {
    const ids = contactIds(member);
    const cached = ids.map((id) => contactNames.get(id)).find(Boolean);
    const label = [
      member.notify,
      member.name,
      cached?.notify,
      cached?.name,
      member.verifiedName,
    ].find(Boolean);
    if (label) for (const id of ids) names.set(id, label);
  }
  const label = (actor) => dashboardLabel(config, actor, names.get(actor));
  const entry = ({ actor, ...score }) => ({ name: label(actor), ...score });
  const board = (data) => ({
    limited: data.limited,
    rows: data.rows.map(entry),
  });
  return {
    group: { id: chat, name: displayName(meta.subject) || "WhatsApp group" },
    period: rankingPeriod(week),
    supportedWeeks: rankingWeeks,
    matches: [...boards, ...(pokemon.match ? [pokemon.match] : [])].map(
      ({ players, next, ...match }) => ({
        ...match,
        players: players.map((id) => (id ? label(id) : "Game opponent")),
        next: next ? label(next) : null,
      }),
    ),
    activity: board(activity),
    pokemon: board(pokemon.ranking),
    solitaire: Object.fromEntries(
      Object.entries(solitaire).map(([mode, data]) => [
        mode,
        { weekly: board(data.weekly), lifetime: data.lifetime.map(entry) },
      ]),
    ),
  };
}
