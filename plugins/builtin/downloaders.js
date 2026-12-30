import { CommandError } from "../../src/core/moderation.js";
import { ffmpegUnavailable } from "../../src/core/ffmpeg.js";
import { platformFor, socialDownload } from "../../src/downloaders/social.js";

const youtube = [undefined, "ytdl", "play", "mp3", "video", "igdl"];

export default {
  name: "downloaders",
  commands: [
    {
      name: "mega",
      aliases: ["mg"],
      description: "Download a file from a public MEGA share link",
    },
    {
      name: "videy",
      aliases: ["vd"],
      description: "Download a public Videy video",
    },
    {
      name: "sfile",
      aliases: ["sf"],
      description: "Download a public Sfile document",
    },
    {
      name: "ytdl",
      aliases: ["youtube"],
      description:
        "YouTube link or search: choose audio/video, quality and delivery",
    },
    {
      name: "download",
      quoteInput: true,
      usage:
        "<TikTok, Instagram, Facebook, X, Threads, Pinterest, Spotify, SoundCloud or YouTube link>",
      aliases: ["dl"],
      description: "Download media from a supported platform or search YouTube",
    },
    {
      name: "tiktok",
      aliases: ["ttdl", "tt"],
      description: "Download a public TikTok video or photo post",
    },
    {
      name: "facebook",
      aliases: ["fb", "fbdl"],
      description: "Download a public Facebook video",
    },
    {
      name: "twitter",
      aliases: ["tw", "xdl"],
      description: "Download the videos or pictures of a public X post",
    },
    {
      name: "threads",
      aliases: ["th", "threadsdl"],
      description: "Download media from a public Threads post",
    },
    {
      name: "pinterest",
      aliases: ["pin", "pindl"],
      description: "Download a Pinterest pin or search for pictures",
    },
    {
      name: "spotifyplay",
      aliases: ["spotify", "sp"],
      description: "Get a song from a Spotify link or its name",
    },
    {
      name: "soundcloud",
      aliases: ["scdl"],
      description: "Download a public SoundCloud track",
    },
    {
      name: "mediafire",
      aliases: ["mf"],
      description: "Download a public MediaFire file as a document",
    },
    {
      name: "play",
      aliases: ["song", "music", "yt", "ytplay"],
      description: "Find a YouTube video and choose MP3 or MP4",
    },
    {
      name: "mp3",
      aliases: ["ytmp3", "yta"],
      description: "Download YouTube audio from a name, link or quoted link",
    },
    {
      name: "video",
      aliases: ["mp4", "ytmp4", "ytv", "ytvideo"],
      description: "Download YouTube video from a name, link or quoted link",
    },
    {
      name: "igdl",
      aliases: ["instagram", "insta"],
      description:
        "Download a public Instagram post or reel; browse carousel items",
    },
  ],
  async run(context) {
    const input = (context.text || context.quoted?.text || "").trim();
    const command =
      context.command === "download"
        ? (platformFor(input) ?? "ytdl")
        : context.command;
    if (command === "spotifyplay" || !youtube.includes(command)) {
      try {
        return await socialDownload(command, input, context);
      } catch (error) {
        context.signal.throwIfAborted();
        if (command !== "spotifyplay" || error.name === "CommandError")
          throw error;
        // The song itself comes from YouTube.
        context.log.warn({ err: error }, "youtube_download_failed");
        throw new CommandError(
          "I couldn't get this song from YouTube. Try again later.",
        );
      }
    }
    if (command === "igdl") {
      try {
        return await context.instagramDownload();
      } catch (error) {
        context.signal.throwIfAborted();
        if (error.name === "CommandError") throw error;
        context.log.warn({ err: error }, "instagram_delivery_failed");
        throw new CommandError(
          "Could not send this Instagram media. Try again later.",
        );
      }
    }
    try {
      const menu = await context.youtubeDownload(command);
      if (menu) return await context.interactive(menu);
    } catch (error) {
      context.signal.throwIfAborted();
      if (error.name === "CommandError") throw error;
      context.log.warn({ err: error }, "youtube_download_failed");
      const messages = {
        FFMPEG_NOT_FOUND: ffmpegUnavailable,
        BOT_CHECK:
          "YouTube is blocking downloads from this server. Try again later or ask the owner to check the server's YouTube access.",
        RATE_LIMITED:
          "YouTube is rate-limiting this server. Wait a while before trying again.",
        PRIVATE_VIDEO: "That YouTube video is private or requires sign-in.",
        AGE_RESTRICTED: "That YouTube video requires age verification.",
        VIDEO_UNAVAILABLE: "That YouTube video is unavailable.",
        NO_SUITABLE_FORMAT:
          "No compatible downloadable format is available. Try another video.",
      };
      throw new CommandError(
        messages[error.code] ??
          "Could not download this YouTube video. Try again later or choose a shorter video.",
      );
    }
  },
};
