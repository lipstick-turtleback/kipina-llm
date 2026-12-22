import assert from "node:assert/strict";
import test from "node:test";
import { writeAnswer } from "../src/answer.js";
import { stop, thinkEnd, thinkStart } from "../src/conversation.js";

// Writes `first`, over and over when it is a function, and `then` once its
// thought has been closed.
const fake = (first, then = [7, 8]) => ({
  capacity: 4096,
  asked: [],
  kept: [],
  async *write(ids, { max, keep }) {
    this.asked.push(ids);
    this.kept.push(keep);
    const words = ids.includes(thinkEnd) ? then : first;
    for (let i = 0; i < Math.min(max, words.length); i += 3)
      yield words.slice(i, i + 3);
  },
});
const all = async (model, options) => {
  const written = [];
  for await (const fresh of writeAnswer(model, [1, 2], options))
    written.push(...fresh);
  return written;
};
const circles = [thinkStart, ...Array(3000).fill(5)];

test("an endless thought is closed, and an answer follows", async () => {
  for (const think of [false, true]) {
    const model = fake(circles);
    const written = await all(model, { think });
    assert.deepEqual(written.slice(-3), [thinkEnd, 7, 8]);
    assert.ok(written.length < (think ? 1510 : 210));
    // It goes on from exactly what it had written.
    assert.deepEqual(model.asked[1], [1, 2, ...written.slice(0, -2)]);
  }
});

test("a long question still leaves half of the room for the answer", async () => {
  const model = { ...fake(circles), capacity: 302 };
  assert.ok((await all(model, { think: true })).length < 160);
});

test("what ends by itself is left alone", async () => {
  const short = [thinkStart, 5, 5, thinkEnd, 7];
  const model = fake(short);
  assert.deepEqual(await all(model), short);
  const long = Array(900).fill(6); // An answer, without a thought.
  assert.deepEqual(await all(fake(long)), long);
  assert.equal(model.asked.length, 1);
  assert.equal((await all(fake(circles), { max: 120 })).length, 120);
});

test("the instructions are kept, and with thoughts the question too", async () => {
  const newLine = 10;
  const ids = [1, 2, stop, newLine, 3, 4, 5, stop, newLine, 6];
  for (const [think, keep] of [
    [false, [4]],
    [true, [4, 9]],
  ]) {
    const model = fake([7]);
    for await (const _ of writeAnswer(model, ids, { think }));
    assert.deepEqual(model.kept, [keep]);
  }
});
