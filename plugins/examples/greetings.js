export default {
  name: "greetings",
  commands: ["hello", "goodbye"],
  description: "Simple greetings",
  async run({ command, text, reply }) {
    switch (command) {
      case "hello":
        return reply(text ? `Hello, ${text}!` : "Hello from Nayra!");
      case "goodbye":
        return reply("See you soon!");
    }
  },
};
