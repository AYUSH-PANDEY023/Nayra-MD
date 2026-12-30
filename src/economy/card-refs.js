// How players point at a card, listing or offer: by its number in a list or by
// its name, never by an internal ID.
//
// 3 or "deck 3" is a slot in the active deck, c5 or "coll 5" a number in the
// collection. Buttons still use IDs, which players don't see, so those work too.
import { CommandError } from "../core/moderation.js";
import { named, plain, quoted } from "../core/pick.js";

const fail = (text) => {
  throw new CommandError(text);
};
export const isCardId = (value) => /^[a-f0-9]{12}$/.test(value ?? "");
// The arguments without the tagged player.
export const untagged = (args) => args.filter((arg) => !/^@\d+$/.test(arg));

// Cards outside every deck. `coll` numbers them from 1.
export const activeDeck = (collection) => collection.activeDeck ?? "main";
export const deckEntries = (collection) => ({
  ...(collection.decks ?? {}),
  [activeDeck(collection)]: collection.deck,
});
export const looseCards = (collection) => {
  const placed = new Set(Object.values(deckEntries(collection)).flat());
  return collection.cards.filter((card) => !placed.has(card.id));
};

// Where an owned card sits, and the short way to type it (`ref`).
export function cardLocation(collection, card) {
  const position = (slots) => (slots ?? []).indexOf(card.id) + 1;
  const slot = position(collection.deck);
  if (slot)
    return {
      text: `Deck *${activeDeck(collection)}* · slot ${slot}`,
      number: slot,
      ref: String(slot),
      inActiveDeck: true,
    };
  for (const [name, slots] of Object.entries(collection.decks ?? {}))
    if (position(slots))
      return { text: `Deck *${name}* (not active) · slot ${position(slots)}` };
  const number =
    looseCards(collection).findIndex((row) => row.id === card.id) + 1;
  return {
    text: number ? `Collection · #${number}` : "Collection",
    number,
    ref: number ? `c${number}` : undefined,
    inCollection: true,
  };
}

const PLACE = /^(?:(deck|d|collection|coll|c)\s*)?#?([1-9]\d{0,2})$/;

// The owned card a player typed. `from` is the list a bare number refers to.
export function ownedCard(
  collection,
  value,
  { prefix = "-", from = "deck", cardName, owner = "You" },
) {
  const text = plain(value);
  const theirs = owner !== "You";
  if (!text)
    fail(
      `Say which card: its number in ${prefix}deck, c and its number in ${prefix}coll (like c5), or its name.`,
    );
  if (isCardId(text)) {
    const card = collection.cards.find((item) => item.id === text);
    if (card) return card;
    // A button under someone else's card, or one that has been sold.
    fail(
      theirs
        ? `${owner} no longer has that card.`
        : `That card isn't yours, so you can't use its button. Your own cards are in ${prefix}deck and ${prefix}coll.`,
    );
  }
  const [, place, digits] = PLACE.exec(text) ?? [];
  if (digits) {
    const inDeck = place ? place.startsWith("d") : from === "deck";
    const card = inDeck
      ? collection.cards.find((row) => row.id === collection.deck[digits - 1])
      : looseCards(collection)[digits - 1];
    if (card) return card;
    // A few characters are called something like C17.
    const exact = named(collection.cards, text, cardName);
    if (place && exact.length === 1) return exact[0];
    fail(
      theirs
        ? `${owner} has no card number ${digits} in their ${inDeck ? "deck" : "collection"}.`
        : inDeck
          ? `Your deck has no card number ${digits}. See ${prefix}deck. For a card in ${prefix}coll, type c${digits}.`
          : `Your collection has no card number ${digits}. See ${prefix}coll.`,
    );
  }
  const matches = named(collection.cards, text, cardName);
  if (matches.length === 1) return matches[0];
  if (!matches.length)
    fail(
      theirs
        ? `${owner} has no card called ${quoted(value)}.`
        : `You have no card called ${quoted(value)}. See ${prefix}deck and ${prefix}coll.`,
    );
  const places = matches.slice(0, 8).map((card) => {
    const at = cardLocation(collection, card);
    return `▸ *${cardName(card)}* · ${at.ref ? `type *${at.ref}*` : at.text}`;
  });
  fail(
    `${theirs ? `${owner} has` : "You have"} ${matches.length} cards matching ${quoted(value)}. Use a number instead:\n\n${places.join("\n")}${matches.length > 8 ? `\n…and ${matches.length - 8} more.` : ""}`,
  );
}
