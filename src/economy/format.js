// Shared look for economy and casino replies, so every screen reads the same:
// a bold title, an optional italic subtitle, emoji-labelled rows, progress
// bars, and monospace command tips at the bottom.

export const money = (n) => `${n.toLocaleString("en-US")} NCR`;

// Signed amount with a real minus sign, e.g. +90 NCR or −100 NCR.
export const signed = (n) =>
  `${n > 0 ? "+" : n < 0 ? "−" : "±"}${money(Math.abs(n))}`;

// ▰▰▰▱▱▱▱▱▱▱ 30% (pass percent = false to leave out the percentage)
export function bar(value, max, size = 10, percent = true) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const filled = Math.round(ratio * size);
  const blocks = `${"▰".repeat(filled)}${"▱".repeat(size - filled)}`;
  return percent ? `${blocks} ${Math.round(ratio * 100)}%` : blocks;
}

// 8s · 4m 10s · 23h 59m · 6d 23h
export function duration(ms) {
  if (ms <= 0) return "ready now";
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return seconds % 60 ? `${minutes}m ${seconds % 60}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

export const row = (icon, label, value) => `${icon} *${label}:* ${value}`;

export const code = (prefix, command) => `\`${prefix}${command}\``;

export const tips = (prefix, ...commands) =>
  `💡 ${commands.map((command) => code(prefix, command)).join(" · ")}`;

// A WhatsApp display name that is safe to show in a reply: no formatting
// marks, tags or phone numbers.
export const cleanName = (value) =>
  typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Bidi_Control}*_~`@]/gu, "")
        .replace(/\+?\d{7,}/g, "")
        .trim()
        .slice(0, 32)
    : "";
export const medal = (index) => ["🥇", "🥈", "🥉"][index] ?? `${index + 1}.`;

// panel("👛 *WALLET*", ["_Faith_"], [rows...], [tips]) joins each block's
// lines and separates blocks with a blank line. Empty values are skipped.
// The title may be an array: [title, subtitle] keeps them on adjacent lines.
export function panel(title, ...blocks) {
  return [title, ...blocks]
    .map((block) =>
      (Array.isArray(block) ? block : [block]).filter(Boolean).join("\n"),
    )
    .filter(Boolean)
    .join("\n\n");
}

export const ITEM_ICONS = {
  bait: "🪱",
  shield: "🛡️",
  mysterybox: "🎁",
  rod: "🎣",
  pickaxe: "⛏️",
  laptop: "💻",
  fish: "🐟",
  salmon: "🍣",
  tuna: "🐠",
  pearl: "🦪",
  ore: "🪨",
  gem: "💎",
  herb: "🌿",
  pelt: "🦊",
};

export const GAME_ICONS = {
  coinflip: "🪙",
  gamble: "🎲",
  slot: "🎰",
  roulette: "🎡",
  poker: "🃏",
  scratchcard: "🎟️",
  lottery: "🎫",
};
