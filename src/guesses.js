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
  for (let i = 0; i < data.length / size; i++) {
    const [words, sure, scores] = [0, 1, 2 + before].map((part) => {
      const from = i * size + part * shortlist;
      return data.subarray(from, from + shortlist);
    });
    chance *= sure[before];
    before = scores.indexOf(Math.max(...scores));
    guesses.push(words[before]);
    chances.push(chance);
  }
  return { guesses, chances };
}
