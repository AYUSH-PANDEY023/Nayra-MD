const LEAD =
  /\b([Uu]se|[Ss]end|Open|[Ss]ee|example|them with)( )([a-z][a-z0-9]{2,})\b|\b(from|check)( )([a-z][a-z0-9]{2,})(?=\.)/g;

// Hints in error texts name commands plainly ("Use fishing cancel."), because
// the code behind them doesn't know this bot's prefix. This writes it in, so
// people can copy the command as it stands.
export function prefixCommands(text, prefix, isCommand) {
  const named = new Set();
  const add = (all, lead, space, name) =>
    isCommand(name)
      ? (named.add(name), `${lead}${space}${prefix}${name}`)
      : all;
  text = String(text).replace(LEAD, (all, a, b, c, d, e, f) =>
    d ? add(all, d, e, f) : add(all, a, b, c),
  );
  // The rest of "Use fishing, fishing cancel" or "Use pmap or trainer <name>".
  return named.size
    ? text.replace(
        /(, |\bor )([a-z][a-z0-9]+)\b(?=( <| to see)?)/g,
        (all, joint, name, value) =>
          named.has(name) || (joint === "or " && value && isCommand(name))
            ? `${joint}${prefix}${name}`
            : all,
      )
    : text;
}
