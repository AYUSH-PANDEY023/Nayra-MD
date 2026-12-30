import { recordCodec } from "./crypto.js";
import { userJid } from "../core/jid.js";

export async function migratePolicy(store, config) {
  let converted = 0;
  for (const plugin of ["moderator", "group"]) {
    const namespace = `${config.sessionId}:plugin:${plugin}`;
    const codec = recordCodec(config.authKey, namespace);
    let after = "";
    do {
      const rows = await store.list(namespace, { after, limit: 250 });
      if (!rows.length) break;
      const updates = {};
      for (const row of rows) {
        if (/^v[12]\./.test(row.value)) {
          codec.decode(row.value, row.key);
          continue;
        }
        const value = JSON.parse(row.value);
        const users = (list, max) =>
          Array.isArray(list) &&
          list.length <= max &&
          list.every((id) => userJid(id) === id);
        if (plugin === "moderator") {
          if (
            row.key !== "settings" ||
            !["public", "private", "self"].includes(value.mode) ||
            !users(value.moderators, 128) ||
            !users(value.bannedUsers, 512) ||
            !Array.isArray(value.bannedGroups) ||
            value.bannedGroups.length > 256 ||
            value.bannedGroups.some(
              (id) => !/^\d{1,30}(?:-\d{1,20})?@g\.us$/.test(id),
            ) ||
            (value.pmEnabled !== undefined &&
              typeof value.pmEnabled !== "boolean")
          )
            throw new Error(
              "Legacy moderator policy is invalid; review it before migration.",
            );
        } else if (
          !/^settings:\d{1,30}(?:-\d{1,20})?@g\.us$/.test(row.key) ||
          !value ||
          ["welcome", "antilink", "antidel"].some(
            (key) => typeof value[key] !== "boolean",
          ) ||
          (value.chatbotgc !== undefined &&
            typeof value.chatbotgc !== "boolean")
        )
          throw new Error(
            "Legacy group policy is invalid; review it before migration.",
          );
        updates[row.key] = codec.encode(value, row.key);
      }
      if (Object.keys(updates).length) {
        await store.setMany(namespace, updates);
        converted += Object.keys(updates).length;
      }
      after = rows.at(-1).key;
    } while (true);
  }
  return converted;
}
