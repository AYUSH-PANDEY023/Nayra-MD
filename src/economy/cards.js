const VALUES = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
];
export const cardText = (card) =>
  `${VALUES[card % 13]}${["♠", "♥", "♦", "♣"][Math.floor(card / 13)]}`;

export function dealPoker(roll) {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = roll(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return [deck.slice(0, 5), deck.slice(5, 10)];
}
export function evaluateHand(hand) {
  if (
    !Array.isArray(hand) ||
    hand.length !== 5 ||
    new Set(hand).size !== 5 ||
    hand.some((n) => !Number.isInteger(n) || n < 0 || n > 51)
  )
    throw new Error("Invalid poker hand");
  const ranks = hand.map((n) => (n % 13) + 2).sort((a, b) => b - a);
  const counts = new Map();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = hand.every(
    (n) => Math.floor(n / 13) === Math.floor(hand[0] / 13),
  );
  const straight =
    counts.size === 5 &&
    (ranks[0] - ranks[4] === 4
      ? ranks[0]
      : ranks.join(",") === "14,5,4,3,2"
        ? 5
        : 0);
  if (flush && straight) return { name: "Straight flush", rank: [8, straight] };
  if (groups[0][1] === 4)
    return { name: "Four of a kind", rank: [7, ...groups.map(([r]) => r)] };
  if (groups[0][1] === 3 && groups[1][1] === 2)
    return { name: "Full house", rank: [6, ...groups.map(([r]) => r)] };
  if (flush) return { name: "Flush", rank: [5, ...ranks] };
  if (straight) return { name: "Straight", rank: [4, straight] };
  const rank =
    groups[0][1] === 3
      ? 3
      : groups[0][1] === 2
        ? groups[1][1] === 2
          ? 2
          : 1
        : 0;
  return {
    name: ["High card", "One pair", "Two pair", "Three of a kind"][rank],
    rank: [rank, ...groups.map(([r]) => r)],
  };
}
export function compareHands(a, b) {
  const left = evaluateHand(a).rank,
    right = evaluateHand(b).rank;
  for (let i = 0; i < left.length; i++)
    if (left[i] !== right[i]) return Math.sign(left[i] - right[i]);
  return 0;
}
