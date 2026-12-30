// What was typed after the first `count` words, with its line breaks. A
// command's `args` have lost those.
export const afterWords = (text, count) =>
  new RegExp(`^(?:\\S+(?:\\s+|$)){${count}}([\\s\\S]*)$`).exec(text)?.[1] ?? "";
export const oneLine = (text) => text.replace(/\s+/g, " ");
