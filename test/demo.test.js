import assert from "node:assert/strict";
import test from "node:test";
import {
  benchmark,
  emptyResults,
  metrics,
  prompts,
} from "../examples/chat/bench.js";
import { highlight } from "../examples/chat/highlight.js";
import { pickIdeas } from "../examples/chat/ideas.js";

test("each new chat draws one fresh idea from each of three pools", () => {
  const all = new Set();
  for (let i = 0; i < 10; i++) {
    const random = () => (i + 0.5) / 10;
    const ideas = pickIdeas([], random);
    assert.equal(ideas.length, 3);
    for (const idea of ideas) all.add(idea);
    for (const next of pickIdeas(ideas, random)) {
      assert.ok(!ideas.includes(next));
    }
  }
  assert.equal(all.size, 30);
});

test("the benchmark separates first-token latency from generation speed", () => {
  assert.deepEqual(metrics(5, 105, 605, 51), {
    first: 100,
    speed: 100,
    tokens: 51,
  });
  assert.equal(metrics(5, 105, 105, 1).speed, null);
  assert.equal(metrics(5, 105, 105, 0), undefined);
});

test("the benchmark keeps plain, automatic and fixed results separate for each length", () => {
  const scores = emptyResults();
  scores.Quick[2].JSON = { speed: 90 };
  assert.deepEqual(scores.Quick[3], {});
  assert.deepEqual(scores.Quick.Auto, {});
  assert.deepEqual(scores.Quick.plain, {});
  assert.deepEqual(scores.Extended[2], {});
});

test("both benchmark lengths run the same isolated prompts and count actual output", async () => {
  for (const [length, maxTokens, draftLength] of [
    ["Quick", 128, 2],
    ["Extended", 512, 3],
    ["Extended", 512, undefined],
  ]) {
    const { signal } = new AbortController();
    const events = [];
    const inputs = [];
    const lfm = {
      async *chat(messages, options) {
        assert.equal(options.signal, signal);
        assert.equal(options.maxTokens, maxTokens);
        assert.equal(options.draftLength, draftLength);
        inputs.push(messages);
        // Two template tokens precede the generated tokens in each snapshot.
        yield { tokens: [1, 2, 3] };
        yield { tokens: [1, 2, 3, 4, 5] };
      },
    };
    await benchmark(lfm, { length, draftLength }, signal, (event) =>
      events.push(event),
    );
    assert.deepEqual(
      inputs,
      prompts.map(([, content]) => [{ role: "user", content }]),
    );
    assert.deepEqual(
      events
        .filter((event) => event.type === "result")
        .map(({ label, stats }) => [label, stats.tokens]),
      [
        ["JSON", 3],
        ["JavaScript", 3],
        ["Story", 3],
      ],
    );
    assert.equal(events.at(-1).type, "finished");
  }
});

test("highlighting preserves every streaming prefix and the exact code to copy", () => {
  for (const [lang, text, expected] of [
    [
      "json",
      '[\n  {"city": "New York", "n": 2, "capital": false}\n]',
      ["key", "string", "key", "value", "key", "value"],
    ],
    [
      "JavaScript",
      'const html = "<img onerror=alert(1)>"; // #',
      ["keyword", "string", "comment"],
    ],
    [
      "py",
      'def hello():\n    return "a\\"b" # hi',
      ["keyword", "keyword", "string", "comment"],
    ],
    ["unknown", "def fn(): 17", []],
  ]) {
    for (let i = 0; i <= text.length; i++) {
      const prefix = text.slice(0, i);
      assert.equal(
        highlight(prefix, lang)
          .map((part) => part.text)
          .join(""),
        prefix,
      );
    }
    assert.deepEqual(
      highlight(text, lang)
        .map((part) => part.kind)
        .filter(Boolean),
      expected,
    );
  }
});
