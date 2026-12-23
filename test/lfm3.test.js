import assert from "node:assert/strict";
import test from "node:test";
import { thinkEnd, thinkStart } from "../src/conversation.js";
import { filesFor } from "../src/files.js";
import { Lfm3, TooLongError } from "../src/index.js";

const messages = [{ role: "user", content: "Hi" }];
function engine(overrides = {}) {
  const tokenizer = {
    encode: () => ({ ids: [thinkStart, thinkEnd] }),
    decode: (ids) => String.fromCharCode(...ids),
  };
  const model = {
    capacity: 4096,
    async *write() {
      yield [65];
      yield [66];
    },
    async prepare() {},
    async dispose() {},
    ...overrides,
  };
  return new Lfm3(model, tokenizer);
}

test("aborting a stream releases the queue and preserves earlier snapshots", async () => {
  const lfm = engine();
  const stop = new AbortController();
  const stream = lfm.chat(messages, { signal: stop.signal });
  const { value: first } = await stream.next();
  assert.equal(first.content, "A");
  const second = Array.fromAsync(lfm.chat(messages));
  stop.abort();
  await assert.rejects(stream.next(), { name: "AbortError" });
  const answers = await second;
  assert.equal(answers.at(-1).content, "AB");
  assert.deepEqual(answers[0].tokens, first.tokens);
  assert.equal(answers[0].tokens.length, 3);
  await lfm.dispose();
});

test("disposal waits for a stream to close, runs once and rejects new work", async () => {
  let released = 0;
  const lfm = engine({
    dispose: async () => {
      released++;
    },
  });
  const stream = lfm.chat(messages);
  await stream.next();
  const closing = lfm.dispose();
  await assert.rejects(lfm.prepare(messages), /disposed/);
  assert.equal(released, 0);
  await stream.return();
  await Promise.all([closing, lfm.dispose()]);
  await assert.rejects(lfm.chat(messages).next(), /disposed/);
  assert.equal(released, 1);
});

test("invalid limits and oversized prompts fail before writing", async () => {
  const lfm = engine({ capacity: 1025 });
  for (const maxTokens of [-1, 0.5, NaN])
    await assert.rejects(lfm.chat(messages, { maxTokens }).next(), /maxTokens/);
  await assert.rejects(lfm.chat(messages).next(), TooLongError);
});

test("draft length is per answer and requires a loaded drafter", async () => {
  const lengths = [];
  const lfm = engine({
    drafter: {},
    async *write(_ids, { draftLength }) {
      lengths.push(draftLength);
      yield [65];
    },
  });
  for (const draftLength of [null, 0, 1, 2.5, 10, "3", NaN])
    await assert.rejects(
      lfm.chat(messages, { draftLength }).next(),
      /draftLength/,
    );
  await assert.rejects(
    engine().chat(messages, { draftLength: 3 }).next(),
    /requires DSpark/,
  );
  for (const draftLength of [2, 3, 9, undefined])
    await Array.fromAsync(lfm.chat(messages, { draftLength }));
  assert.deepEqual(lengths, [2, 3, 9, undefined]);
});

test("cancellation and malformed custom files fail before opening a GPU session", async () => {
  const signal = AbortSignal.abort();
  await assert.rejects(Lfm3.load({ signal }), { name: "AbortError" });
  await assert.rejects(
    Lfm3.load({ file: () => new Uint8Array(0) }),
    /Expected .* bytes/,
  );
});

test("the public file selection matches each engine mode", () => {
  const names = (options) => filesFor(options).map((f) => f.name);
  assert.ok(names().includes("verify.onnx"));
  assert.ok(!names().includes("plain.onnx"));
  const plain = names({ drafter: false });
  assert.ok(plain.includes("plain.onnx"));
  assert.ok(!plain.some((n) => n.includes("dspark") || n === "verify.onnx"));
});
