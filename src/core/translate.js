import { httpJson } from "./http.js";
import { CommandError } from "./moderation.js";

// The languages Google Translate knows, by code.
const CODES =
  "af am ar as az be bg bho bn bs ca ceb cs cy da de el en eo es et eu fa fi fr fy ga gd gl gu ha haw he hi hr ht hu hy id ig is it ja jv ka kk km kn ko ku ky la lb lo lt lv mai mg mi mk ml mn mni mr ms mt my ne nl no ny or pa pl ps pt ro ru rw sa sd si sk sl sm sn so sq sr st su sv sw ta te tg th tk tl tr tt ug uk ur uz vi xh yi yo zh zu".split(
    " ",
  );
const names = new Intl.DisplayNames("en", { type: "language" });
const byName = new Map(
  CODES.map((code) => [names.of(code).toLowerCase(), code]),
);
const spoken = { odia: "or", farsi: "fa", tagalog: "tl", mandarin: "zh" };

export const languageName = (code) => {
  try {
    return names.of(code);
  } catch {
    return code;
  }
};
// "hi", "Hindi" or "zh-TW" as a language code, or undefined.
export function languageCode(value = "") {
  const word = value.trim().toLowerCase();
  const found = byName.get(word) ?? spoken[word];
  if (found) return found;
  const [base, region] = word.split("-");
  if (!CODES.includes(base) || (region && !/^[a-z]{2,4}$/.test(region)))
    return undefined;
  return region ? `${base}-${region.toUpperCase()}` : base;
}

// Translates up to 1,000 characters. `from` may be "auto".
export async function translateText(text, from, to, signal) {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.search = new URLSearchParams({
    client: "gtx",
    sl: from,
    tl: to,
    dt: "t",
    q: text,
  });
  const [parts, , source] = await httpJson(url, { signal, max: 262_144 });
  const result = (parts ?? [])
    .map((part) => part?.[0] ?? "")
    .join("")
    .trim();
  if (!result) throw new CommandError("No translation came back. Try again.");
  return { text: result, source: typeof source === "string" ? source : from };
}
