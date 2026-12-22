// Decides when guessing is worth it. The drafter's guess takes time, and so
// does checking more words at once. In a list or in code most guesses are right
// and that pays off. In a story it often does not, and then LFM3 is faster on
// its own. Everything here is measured while writing, so it fits any device.
const mostGuesses = 9;
const fewestGuesses = 3; // Checking 2 or 3 tokens takes as long as checking 4.
const trial = 6; // Steps with guesses before judging them.
const firstRest = 16; // Tokens to write alone after guessing did not pay off.
const longestRest = 64;
const patience = 0.9; // Guessing may be this much slower before it rests.

// Rough times to start with, compared with reading one token.
const guessRatio = 0.7;
const readRatio = (tokens) => (tokens === 1 ? 1 : 0.95 + 0.11 * tokens);

const blend = (old, now) => (old === undefined ? now : old * 0.8 + now * 0.2);

export class Pace {
  #reads = [];
  #guess;
  #resting = 0;
  #rest = firstRest;
  #steps = 0;
  #words = 0;
  #time = 0;

  readTime(tokens) {
    return this.#reads[tokens] ?? (this.#reads[1] ?? 1) * readRatio(tokens);
  }
  get guessTime() {
    return this.#guess ?? this.readTime(1) * guessRatio;
  }

  // Whether to ask the drafter before the next token. Not for the first one, to
  // know how long a token takes without it.
  get guessing() {
    return this.#reads[1] !== undefined && this.#resting === 0;
  }

  // How many guesses to check, given the chance that each one and all before it
  // are right: as many as give the most words per second.
  best(chances) {
    let expected = 1;
    let count = 0;
    let speed = 1 / (this.guessTime + this.readTime(1));
    for (let i = 0; i < Math.min(chances.length, mostGuesses); i++) {
      expected += chances[i];
      if (i + 1 < fewestGuesses) continue;
      const now = expected / (this.guessTime + this.readTime(i + 2));
      if (now > speed) {
        speed = now;
        count = i + 1;
      }
    }
    return count;
  }

  wroteAlone(time) {
    this.#reads[1] = blend(this.#reads[1], time);
    if (this.#resting > 0) this.#resting--;
  }

  wroteWithGuesses({ checked, words, guessTime, readTime }) {
    this.#guess = blend(this.#guess, guessTime);
    this.#reads[checked + 1] = blend(this.#reads[checked + 1], readTime);
    this.#steps++;
    this.#words += words;
    this.#time += guessTime + readTime;
    if (this.#steps < trial) return;
    if (this.#words / this.#time < patience / this.readTime(1)) {
      this.#resting = this.#rest;
      this.#rest = Math.min(this.#rest * 2, longestRest);
    } else this.#rest = firstRest;
    this.#steps = this.#words = this.#time = 0;
  }
}
