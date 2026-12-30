export function createSolitaireRules(randomInt, CommandError = Error) {
  const SUITS = ["S", "H", "C", "D"];
  const rank = (card) => (card % 13) + 1;
  const suit = (card) => Math.floor(card / 13);
  const cardName = (card) =>
    `${["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"][rank(card)]}${SUITS[suit(card)]}`;
  const fail = (text) => {
    throw new CommandError(text);
  };
  const integer = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const deckValid = (cards) =>
    Array.isArray(cards) &&
    cards.length === 52 &&
    new Set(cards).size === 52 &&
    cards.every((n) => integer(n, 51));
  function shuffledDeck(random = randomInt) {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      const j = random(i + 1);
      if (!integer(j, i)) throw new Error("Invalid shuffle source");
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }
  function deal(deck) {
    if (!deckValid(deck)) throw new Error("Invalid Solitaire deal");
    const stock = [...deck];
    const tableau = Array.from({ length: 7 }, (_, i) => ({
      cards: Array.from({ length: i + 1 }, () => stock.pop()),
      hidden: i,
    }));
    const p = {
      stock,
      waste: [],
      foundations: [[], [], [], []],
      tableau,
      redeals: 0,
    };
    validatePosition(p);
    return p;
  }
  function validatePosition(p) {
    const bad = () => {
      throw new Error("Corrupt Solitaire position");
    };
    if (
      !p ||
      !Array.isArray(p.stock) ||
      !Array.isArray(p.waste) ||
      !Array.isArray(p.foundations) ||
      p.foundations.length !== 4 ||
      !Array.isArray(p.tableau) ||
      p.tableau.length !== 7 ||
      !integer(p.redeals, Number.MAX_SAFE_INTEGER)
    )
      bad();
    const all = [...p.stock, ...p.waste];
    p.foundations.forEach((cards, s) => {
      if (
        !Array.isArray(cards) ||
        cards.length > 13 ||
        cards.some((c, i) => c !== s * 13 + i)
      )
        bad();
      all.push(...cards);
    });
    for (const col of p.tableau) {
      if (
        !col ||
        !Array.isArray(col.cards) ||
        col.cards.length > 19 ||
        !integer(col.hidden, 6) ||
        col.hidden > Math.max(0, col.cards.length - 1)
      )
        bad();
      for (let i = col.hidden + 1; i < col.cards.length; i++) {
        if (
          rank(col.cards[i - 1]) !== rank(col.cards[i]) + 1 ||
          suit(col.cards[i - 1]) % 2 === suit(col.cards[i]) % 2
        )
          bad();
      }
      all.push(...col.cards);
    }
    if (!deckValid(all)) bad();
    return p;
  }
  const won = (p) => p.foundations.every((f) => f.length === 13);
  const canFinish = (p) =>
    !p.stock.length && !p.waste.length && p.tableau.every((t) => !t.hidden);
  function placement(p, from, to, count = 1) {
    if (!Number.isInteger(count) || count < 1 || count > 13 || from === to)
      fail("Choose two different piles, and 1 to 13 cards.");
    const sourceType = from?.[0],
      targetType = to?.[0];
    if (
      !/^(W|T[1-7]|F[1-4])$/.test(from ?? "") ||
      !/^(T[1-7]|F[1-4])$/.test(to ?? "")
    )
      fail(
        "Say which column to move from and to, for example move 7 4, move waste 4 or move 7 home.",
      );
    if ((sourceType !== "T" || targetType !== "T") && count !== 1)
      fail("Several cards can only move together from column to column.");
    if (sourceType === "F" && targetType === "F")
      fail("A card that is home can only go back to a column.");
    const col = sourceType === "T" ? p.tableau[Number(from[1]) - 1] : null;
    const source =
      col?.cards ??
      (from === "W" ? p.waste : p.foundations[Number(from[1]) - 1]);
    if (source.length < count || (col && source.length - count < col.hidden))
      fail("There aren't that many open cards there.");
    const cards = source.slice(-count),
      card = cards[0];
    const targetCol = targetType === "T" ? p.tableau[Number(to[1]) - 1] : null;
    const target = targetCol?.cards ?? p.foundations[Number(to[1]) - 1];
    if (targetCol) {
      const top = target.at(-1);
      if (
        top === undefined
          ? rank(card) !== 13
          : rank(top) !== rank(card) + 1 || suit(top) % 2 === suit(card) % 2
      )
        fail(
          "A card goes on one that is one higher and the other colour. Only a King can fill an empty column.",
        );
    } else if (
      suit(card) !== Number(to[1]) - 1 ||
      rank(card) !== target.length + 1
    )
      fail("Cards go home by suit, in order from Ace to King.");
    source.splice(-count);
    target.push(...cards);
    const flipped = Boolean(
      col && col.hidden && col.cards.length === col.hidden,
    );
    if (flipped) col.hidden--;
    return {
      from,
      to,
      count,
      flipped,
      text: `${cardName(card)}${count > 1 ? ` + ${count - 1}` : ""}: ${from} → ${to}${flipped ? " · card revealed" : ""}`,
    };
  }
  function transition(position, action, args, mode) {
    const p = structuredClone(validatePosition(position));
    let last;
    if (action === "move")
      last = placement(
        p,
        args[0],
        args[1],
        args[2] === undefined ? 1 : Number(args[2]),
      );
    else if (action === "draw" || action === "recycle") {
      if (!p.stock.length) {
        if (!p.waste.length) fail("There are no cards left to draw.");
        p.stock = p.waste.reverse();
        p.waste = [];
        p.redeals++;
        last = {
          from: "W",
          to: "S",
          text: "Stock recycled · draw to continue",
        };
      } else {
        if (action === "recycle") fail("Draw the remaining cards first.");
        const count = Math.min(mode, p.stock.length);
        for (let i = 0; i < count; i++) p.waste.push(p.stock.pop());
        last = {
          from: "S",
          to: "W",
          text: `Drew ${count} · waste top ${cardName(p.waste.at(-1))}`,
        };
      }
    } else if (action === "auto") {
      if (!canFinish(p))
        fail(
          "Finishing by itself works once every card is face up and none are left to draw.",
        );
      let moved = 0;
      while (!won(p)) {
        let found = false;
        for (let i = 0; i < 7; i++) {
          const card = p.tableau[i].cards.at(-1);
          if (
            card !== undefined &&
            rank(card) === p.foundations[suit(card)].length + 1
          ) {
            placement(p, `T${i + 1}`, `F${suit(card) + 1}`);
            moved++;
            found = true;
          }
        }
        if (!found || moved > 52) throw new Error("Invalid Solitaire endgame");
      }
      last = { text: `Auto finish · ${moved} cards placed` };
    } else fail("Unknown Solitaire action.");
    validatePosition(p);
    return { position: p, last };
  }
  function legalMoves(p) {
    validatePosition(p);
    const moves = [];
    const add = (from, to, count = 1) => {
      try {
        const next = structuredClone(p);
        const move = placement(next, from, to, count);
        moves.push({
          ...move,
          command: `move ${from} ${to}${count > 1 ? ` ${count}` : ""}`,
        });
      } catch (err) {
        if (!(err instanceof CommandError)) throw err;
      }
    };
    if (p.waste.length) {
      for (let i = 1; i <= 7; i++) add("W", `T${i}`);
      add("W", `F${suit(p.waste.at(-1)) + 1}`);
    }
    for (let i = 0; i < 7; i++) {
      const col = p.tableau[i];
      if (!col.cards.length) continue;
      add(`T${i + 1}`, `F${suit(col.cards.at(-1)) + 1}`);
      for (let count = 1; count <= col.cards.length - col.hidden; count++)
        for (let j = 0; j < 7; j++)
          if (i !== j) add(`T${i + 1}`, `T${j + 1}`, count);
    }
    for (let i = 0; i < 4; i++)
      if (p.foundations[i].length)
        for (let j = 1; j <= 7; j++) add(`F${i + 1}`, `T${j}`);
    return moves;
  }
  // The legal moves worth offering, best first: Aces and Twos home, moves that
  // turn a card over, the drawn card, then the rest. A card only comes back
  // from home as a last resort, and a King that would just change columns is
  // left out.
  function usefulMoves(p) {
    const rate = ({ from, to, count, flipped }) => {
      if (from[0] === "F") return 0;
      const home = to[0] === "F",
        column = from[0] === "T" ? p.tableau[from[1] - 1] : null,
        cards = column ? column.cards : p.waste,
        whole = Boolean(column) && column.cards.length === count;
      if (whole && !home && !p.tableau[to[1] - 1].cards.length) return -1;
      if (home && rank(cards[cards.length - 1]) <= 2) return 9;
      if (flipped) return 8;
      if (home) return 7;
      if (!column) return 6;
      return whole ? 5 : 1;
    };
    return legalMoves(p)
      .map((move) => ({ ...move, score: rate(move) }))
      .filter((move) => move.score >= 0)
      .sort((a, b) => b.score - a.score);
  }
  function publicPosition(game, now) {
    const p = game.position;
    return {
      id: game.id,
      revision: game.revision,
      mode: game.mode,
      status: game.status,
      label: game.label,
      actions: game.actions,
      assisted: game.assisted,
      elapsed: Math.max(0, (game.endedAt ?? now) - game.startedAt),
      redeals: p.redeals,
      stock: p.stock.length,
      wasteCount: p.waste.length,
      waste: p.waste.slice(-game.mode),
      foundations: p.foundations.map((cards) => ({
        count: cards.length,
        top: cards.at(-1) ?? null,
      })),
      tableau: p.tableau.map((t) => ({
        hidden: t.hidden,
        cards: t.cards.map((c, i) => (i < t.hidden ? null : c)),
      })),
      last: game.last ?? null,
    };
  }

  return {
    SUITS,
    rank,
    suit,
    cardName,
    shuffledDeck,
    deal,
    validatePosition,
    won,
    canFinish,
    placement,
    transition,
    legalMoves,
    usefulMoves,
    publicPosition,
  };
}
