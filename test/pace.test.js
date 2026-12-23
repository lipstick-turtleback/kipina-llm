import assert from "node:assert/strict";
import test from "node:test";
import { block, chain } from "../src/guesses.js";
import { Model } from "../src/model.js";
import { Pace } from "../src/pace.js";

const alone = 15;
const guessTime = 12;
const readTime = (tokens) => (tokens === 1 ? 17 : 15 + 2 * tokens);

// Writes with a drafter that is right about `right` tokens in each step.
function write(pace, right, chance, steps) {
  let guessed = 0;
  let words = 0;
  let time = 0;
  for (let i = 0; i < steps; i++) {
    if (!pace.guessing) {
      pace.wroteAlone(alone);
      time += alone;
      words++;
      continue;
    }
    guessed++;
    const checked = pace.best(
      Array.from({ length: 9 }, (_, n) => chance ** (n + 1)),
    );
    const step = { checked, words: Math.min(right, checked) + 1 };
    pace.wroteWithGuesses({
      ...step,
      guessTime,
      readTime: readTime(checked + 1),
    });
    words += step.words;
    time += guessTime + readTime(checked + 1);
  }
  return { guessed: guessed / steps, speed: (words / time) * alone };
}

test("good guesses are all checked, bad ones are not", () => {
  const pace = new Pace();
  pace.wroteAlone(alone);
  assert.equal(pace.best(Array(9).fill(1)), 9);
  assert.equal(pace.best(Array(9).fill(0)), 0);
  const some = pace.best([1, 1, 1, 1, 0, 0, 0, 0, 0]);
  assert.equal(some, 4);
});

test("guessing goes on while it helps", () => {
  const { guessed, speed } = write(new Pace(), 9, 0.99, 200);
  assert.equal(guessed, 199 / 200); // All but the first.
  assert.ok(speed > 2);
});

test("guessing rests when it doesn't help, and tries again", () => {
  const pace = new Pace();
  const { guessed, speed } = write(pace, 0, 0.3, 400);
  assert.ok(guessed > 0 && guessed < 0.2, `guessed ${guessed}`);
  assert.ok(speed > 0.85, `speed ${speed}`);
  assert.ok(write(pace, 9, 0.99, 400).speed > 1.8); // A list after the story.
});

test("each guess follows the one before it", () => {
  const list = 32;
  // For each place: the words, how sure it is of each, and the scores.
  const size = list * (2 + list);
  const data = new Float32Array(block * size);
  for (let place = 0; place < block; place++)
    for (let n = 0; n < list; n++) {
      data[place * size + n] = place * list + n;
      data[place * size + list + n] = 0.5;
      // After word n of a place comes word n + 1 of the next.
      if (n < list - 1) data[place * size + (2 + n) * list + n + 1] = 1;
    }
  const { guesses, chances } = chain({ guesses: { data } });
  assert.deepEqual(
    guesses,
    Array.from({ length: block }, (_, place) => place * list + place + 1),
  );
  assert.deepEqual(chances.slice(0, 3), [0.5, 0.25, 0.125]);
  for (const length of [2, 3, 5, 8]) {
    const short = chain({ guesses: { data: data.subarray(0, length * size) } });
    assert.deepEqual(short.guesses, guesses.slice(0, length));
    assert.deepEqual(short.chances, chances.slice(0, length));
  }
});

test("fixed blocks verify the target's tokens and respect the remaining budget", async () => {
  const model = new Model();
  const lengths = [];
  const reads = [];
  Object.assign(model, {
    capacity: 4096,
    seen: [],
    unseen: [],
    drafter: {},
    pace: new Pace(),
    guess(_token, length) {
      lengths.push(length);
      // The drafter always predicts zero.
      return { guesses: { data: new Float32Array(length * 32 * 34) } };
    },
    read(ids) {
      this.reading = ids;
      reads.push(ids.length);
      // Reject the second guess in the first block.
      return reads.length === 2 ? [0, 7, 8, 9] : ids.map(() => 0);
    },
  });
  const output = await Array.fromAsync(
    model.write([1], { max: 6, draftLength: 3 }),
  );
  assert.deepEqual(output, [[0], [0, 7], [0, 0, 0]]);
  assert.deepEqual(lengths, [3, 3]);
  assert.deepEqual(reads, [1, 4, 3]);
  assert.deepEqual(model.seen, [1, 0, 0, 7, 0, 0]);
  assert.equal(model.pace.guessing, false);
});
