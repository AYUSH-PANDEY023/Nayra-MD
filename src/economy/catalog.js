export const DAY = 86_400_000;
export const MAX_BALANCE = 1_000_000_000;
export const MAX_BET = 10_000;
export const ACTION_DELAY = 8_000;
export const ITEMS = {
  bait: {
    name: "Fishing bait",
    price: 100,
    sell: 25,
    description:
      "Used automatically on the next fishing trip; improves the catch pool.",
  },
  shield: {
    name: "Robbery shield",
    price: 2000,
    sell: 500,
    description: "Use for 24 hours of robbery protection.",
  },
  mysterybox: {
    name: "Mystery box",
    price: 1000,
    sell: 250,
    description: "Open with mysterybox for a random NCR reward.",
  },
  rod: {
    name: "Reinforced rod",
    price: 5000,
    sell: 0,
    unique: true,
    description: "Permanent +5 fishing progress per pull/reel.",
  },
  pickaxe: {
    name: "Steel pickaxe",
    price: 4000,
    sell: 0,
    unique: true,
    description: "Permanent +2 ore per mining trip.",
  },
  laptop: {
    name: "Work laptop",
    price: 6000,
    sell: 0,
    unique: true,
    description: "Permanent 25% bonus on correct work answers.",
  },
  fish: { name: "River fish", sell: 80 },
  salmon: { name: "Salmon", sell: 250 },
  tuna: { name: "Tuna", sell: 500 },
  pearl: { name: "Pearl", sell: 1500 },
  ore: { name: "Ore", sell: 60 },
  gem: { name: "Gem", sell: 1000 },
  herb: { name: "Forest herb", sell: 50 },
  pelt: { name: "Pelt", sell: 150 },
};
export const JOBS = ["courier", "barista", "developer", "mechanic"];
export const ACHIEVEMENTS = [
  {
    id: "first-shift",
    name: "First paycheck",
    stat: "shifts",
    target: 1,
    reward: 500,
  },
  {
    id: "angler",
    name: "First catch",
    stat: "fishCaught",
    target: 1,
    reward: 500,
  },
  {
    id: "miner",
    name: "Ten mining trips",
    stat: "mining",
    target: 10,
    reward: 1000,
  },
  {
    id: "regular",
    name: "Seven daily claims",
    stat: "dailyClaims",
    target: 7,
    reward: 1500,
  },
  {
    id: "veteran",
    name: "Twenty completed shifts",
    stat: "shifts",
    target: 20,
    reward: 2500,
  },
];
export const TIERS = [
  { name: "Gold", score: 700, limit: 50000, fee: 7 },
  { name: "Silver", score: 550, limit: 20000, fee: 10 },
  { name: "Bronze", score: 400, limit: 5000, fee: 15 },
];
export const RED = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);
