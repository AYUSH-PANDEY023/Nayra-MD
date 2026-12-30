import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
} from "@whiskeysockets/baileys";

export const SOUND_STICKER_MIMETYPE = "audio/ogg; codecs=opus";

// WhatsApp sound stickers are an animated stickerMessage that carries an
// audioMessage, wrapped in audioStickerMessage (a FutureProofMessage) the way
// WhatsApp's own clients send them. Baileys picks mediatype="sticker" for it.
export async function sendSoundSticker(
  socket,
  chat,
  { sticker, soundSticker: { audio, seconds } },
  { quoted, logger, signal } = {},
) {
  const options = {
    upload: socket.waUploadToServer,
    logger,
    mediaUploadTimeoutMs: 30_000,
  };
  const { stickerMessage } = await prepareWAMessageMedia({ sticker }, options);
  signal?.throwIfAborted();
  const { audioMessage } = await prepareWAMessageMedia(
    { audio, mimetype: SOUND_STICKER_MIMETYPE, seconds, ptt: false },
    options,
  );
  signal?.throwIfAborted();
  const message = generateWAMessageFromContent(
    chat,
    {
      audioStickerMessage: {
        message: {
          stickerMessage: {
            ...stickerMessage,
            isAnimated: true,
            premium: 0,
            stickerSentTs: Date.now(),
            audioMessage,
          },
        },
      },
    },
    { userJid: socket.user?.id, ...(quoted ? { quoted } : {}) },
  );
  await socket.relayMessage(chat, message.message, {
    messageId: message.key.id,
  });
  return message;
}
