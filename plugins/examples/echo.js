export default {
  name: "echo",
  commands: ["echo"],
  description: "Repeat your text",
  async run({ text, reply, signal }) {
    signal.throwIfAborted();
    await reply(text || "Add text after the command.");
  },
};
