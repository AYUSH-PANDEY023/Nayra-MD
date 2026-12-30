import { randomInt } from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { createSolitaireRules } from "../../web/solitaire/rules.js";

export const {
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
} = createSolitaireRules(randomInt, CommandError);
