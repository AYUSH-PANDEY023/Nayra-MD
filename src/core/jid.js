export function userJid(value) {
  if (typeof value !== "string") return null;
  const match =
    /^(\d{1,20})(?:_\d{1,5})?(?::\d{1,10})?@(s\.whatsapp\.net|c\.us|lid)$/.exec(
      value,
    );
  return match
    ? `${match[1]}@${match[2] === "c.us" ? "s.whatsapp.net" : match[2]}`
    : null;
}
// The "@number" WhatsApp shows as a tag. It only becomes one when the full ID
// is also in the message's mentions.
export const tag = (id) => `@${id.split("@")[0]}`;
export const userIds = (...values) => [
  ...new Set(values.map(userJid).filter(Boolean)),
];
export const contactIds = (contact) =>
  userIds(contact?.id, contact?.lid, contact?.phoneNumber);
// Who a leaderboard may tag: this chat's members, by the hashed key their game
// is saved under. Tagging anyone else would show their number to strangers.
export async function memberTags(c, keyOf) {
  const members = await Promise.resolve(c.members?.()).catch(() => []);
  return new Map((members ?? []).map(({ phone, id }) => [keyOf(phone), id]));
}
export const overlaps = (left, right) => left.some((id) => right.includes(id));
