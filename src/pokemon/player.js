import { createHash } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { tag } from "../core/jid.js";
import { EGGS, stats, label } from "./catalog.js";

export const fail = (text) => {
  throw new CommandError(text);
};
// Tags a trainer in the reply. handle() turns `tagged` into real mentions.
export const mention = (c, actor) => {
  if (!c.tagged?.includes(actor)) c.tagged?.push(actor);
  return tag(actor);
};
export const profileKey = (actor) =>
  `p:${createHash("sha256").update(actor).digest("hex")}`;
export const count = (text, max = 99) => {
  if (!/^[1-9]\d*$/.test(String(text)) || Number(text) > max)
    fail(`Choose a whole number from 1 to ${max}.`);
  return Number(text);
};
export const choose = (list, slot) =>
  list[count(slot, list.length) - 1] ?? fail("That slot is empty.");
export const ready = (p) =>
  p.party.some((m) => m.hp > 0) ||
  fail("Your party has fainted. Use heal center before battling.");
export const idle = (p) =>
  !p.busy ||
  fail("Finish your current battle or challenge first, or run from it.");
export const add = (p, mon) => {
  if (p.party.length < 6) p.party.push(mon);
  else if (p.pc.length < 200) p.pc.push(mon);
  else fail("Your PC is full (200 Pokémon). Release a Pokémon first.");
  if (!p.dex.includes(mon.species)) p.dex.push(mon.species);
};
export const progress = (p, steps) => {
  for (const egg of p.eggs)
    egg.steps = Math.min(EGGS[egg.type].steps, egg.steps + steps);
};
export const credit = (p, amount) => {
  p.coins = Math.min(1_000_000_000, p.coins + amount);
};
export const pay = (p, amount) => {
  if (p.coins < amount)
    fail(
      `You need ${amount.toLocaleString("en-US")} NC; your balance is ${p.coins.toLocaleString("en-US")} NC.`,
    );
  p.coins -= amount;
};
export const formatMon = (p, i) =>
  `${i + 1}. ${p.shiny ? "★ " : ""}${label(p)} · Lv.${p.level} · ${p.hp}/${stats(p)[0]} HP${p.status ? ` · ${p.status}` : ""}`;
