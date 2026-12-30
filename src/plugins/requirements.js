// Optional command metadata understood by the dispatcher and the menu:
//
// requires  Host settings a command needs, e.g. ["GIPHY_API_KEY"]. An entry
//           can be "A|B" (any one of them), "NAME=value", or "@field" for a
//           truthy field of the parsed bot config (e.g. "@groqKey"). Commands whose
//           requirements are missing are hidden from the menu, suggestions
//           and the AI assistant, and reply that they aren't set up.
// usage     Arguments shown when the command is sent without any, e.g.
//           "<market number or card name>". The command then never runs without arguments.
// see       A related command named in the usage reply, e.g. "market".
// quoteInput  The command can use a replied-to message instead of arguments.
// listed    false keeps a variant out of the menu listing; it still works
//           and `menu <name>` still describes it.
// formerly  Old names that still work as aliases but print a rename notice.

// Without a config, "@field" requirements count as met; the dispatcher and
// the menu pass the running bot's config.
export function commandAvailable(command, { env = process.env, config } = {}) {
  return (command?.requires ?? []).every((entry) =>
    String(entry)
      .split("|")
      .some((option) => {
        if (option.startsWith("@"))
          return config ? Boolean(config[option.slice(1)]) : true;
        const [name, value] = option.split("=");
        const current = env[name.trim()]?.trim();
        return value === undefined ? Boolean(current) : current === value;
      }),
  );
}

export function usageText(command, prefix, invokedAs) {
  return (
    `Use ${prefix}${invokedAs ?? command.name} ${command.usage}.` +
    (command.see ? ` See ${prefix}${command.see}.` : "")
  );
}

export const unavailableText = (prefix, name) =>
  `${prefix}${name} isn't set up on this bot. Send ${prefix}menu to see what's available.`;
