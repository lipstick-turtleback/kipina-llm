export const block = 9; // The most tokens the drafter guesses at once.
const shortlist = 32;

// The drafter gives a shortlist of words for each place, how well each goes
// after each word of the place before, and how sure it is of each.
//
// This follows the best word after the best word. A chance is how likely it is that
// this guess and all before it are right.
export function chain({ guesses: { data } }) {
  const guesses = [];
  const chances = [];
  const size = shortlist * (2 + shortlist);
  let before = 0;
  let chance = 1;
  // Each position stores token IDs, confidences, then one score row per
  // previous candidate. Scan that row in place, keeping the first tie.
  for (let at = 0; at < data.length; at += size) {
    chance *= data[at + shortlist + before];
    const scores = at + (2 + before) * shortlist;
    before = 0;
    for (let i = 1; i < shortlist; i++)
      if (data[scores + i] > data[scores + before]) before = i;
    guesses.push(data[at + before]);
    chances.push(chance);
  }
  return { guesses, chances };
}
