const types = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "deviceSentMessage",
  "editedMessage",
  "associatedChildMessage",
  "groupStatusMessage",
  "groupStatusMessageV2",
  "audioStickerMessage",
  "imageMessage",
  "videoMessage",
  "audioMessage",
  "instantImageMessage",
  "instantVideoMessage",
  "ptvMessage",
  "stickerMessage",
  "documentMessage",
  "placeholderMessage",
  "secretEncryptedMessage",
  "protocolMessage",
  "conversation",
  "extendedTextMessage",
];

export function messagePath(content) {
  const path = [];
  for (let i = 0; i < 6; i++) {
    const key = types.find((name) => content?.[name] != null);
    path.push(key ?? (content ? "unknown" : "missing"));
    if (!key || !content[key]?.message) break;
    content = content[key].message;
  }
  return path;
}

export function reviveSummary(input) {
  const path = (value) =>
    Array.isArray(value)
      ? value
          .slice(0, 6)
          .map((name) =>
            types.includes(name) || name === "missing" ? name : "unknown",
          )
          .join(" > ")
      : "unknown";
  const fields = [
    "context",
    "quotedMessage",
    "stanzaId",
    "participant",
    "sameChat",
    "quoteAccepted",
    "viewOnce",
    "mediaFlag",
    "directPath",
    "validPath",
    "mediaKey",
    "validKeyLength",
    "url",
    "ptt",
  ];
  return [
    "expected=view-once image/video/audio",
    `commandEnvelope=${path(input.commandEnvelope)}`,
    `quoted=${path(input.raw)}`,
    `normalized=${path(input.normalized)}`,
    ...fields.map((key) => `${key}=${input[key] === true ? "yes" : "no"}`),
    ...(input.original
      ? [
          `original=${path(input.original.raw)}`,
          `original.source=${["notify", "update", "append", "connecting", "stale"].includes(input.original.source) ? input.original.source : "unknown"}`,
          ...[
            "keyViewOnce",
            "authorKnown",
            "directPath",
            "validPath",
            "mediaKey",
            "validKeyLength",
          ].map(
            (key) =>
              `original.${key}=${input.original[key] === true ? "yes" : "no"}`,
          ),
        ]
      : ["original=not matched"]),
  ].join(" · ");
}
