import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { Template } from "@huggingface/jinja";
import { Tokenizer } from "@huggingface/tokenizers";
import {
  conversationIds,
  readAnswer,
  thinkEnd,
  thinkStart,
} from "../src/conversation.js";

// Pretends that each character is a token, so the text can be read back.
const marks = { "<think>": thinkStart, "</think>": thinkEnd };
const letters = {
  encode: (text) => ({
    ids: text
      .match(/<\/?think>|./gsu)
      .map((part) => marks[part] ?? part.codePointAt(0)),
  }),
  decode(ids) {
    assert.ok(ids.length); // The real one refuses an empty list too.
    return ids
      .map(
        (id) =>
          Object.keys(marks).find((mark) => marks[mark] === id) ??
          String.fromCodePoint(id),
      )
      .join("");
  },
};
const system = { role: "system", content: "Be brief." };
const chat = [
  { role: "user", content: "Hello" },
  { role: "assistant", content: "Hi! What can I do?" },
  { role: "user", content: "Name <three> lakes\nin Finland" },
];
const template = new Template(
  readFileSync(join(import.meta.dirname, "chat-template.jinja"), "utf8"),
);
const official = (messages, think, tools) =>
  template.render({
    bos_token: "<|startoftext|>",
    messages,
    ...(tools && { tools }),
    add_generation_prompt: true,
    enable_thinking: think,
  });
const written = (messages, options) =>
  letters.decode(conversationIds(letters, { messages, ...options }));

test("a conversation is written as in Liquid's template", () => {
  for (const think of [false, true])
    for (const list of [chat, chat.slice(0, 1)])
      for (const messages of [list, [system, ...list]])
        assert.equal(written(messages, { think }), official(messages, think));
});

test("the system can say something later too", () => {
  const note = { role: "system", content: "It is late." };
  const messages = [system, ...chat.slice(0, 2), note, chat[2]];
  assert.equal(written(messages), official(messages, false));
});

// What LFM3 writes after an empty thought, or with one.
const answered = (ids, think) => [
  thinkStart,
  ...(think ? [] : [thinkEnd]),
  ...ids,
];

test("the next question goes on exactly where the answer ended", () => {
  const tokens = answered([72, 105]); // Whatever its text says.
  const before = conversationIds(letters, { messages: chat.slice(0, 1) });
  const after = conversationIds(letters, {
    messages: [chat[0], { ...chat[1], tokens }, chat[2]],
  });
  assert.deepEqual(after.slice(0, before.length + 2), [...before, 72, 105]);
});

const tools = [
  { name: "look", description: "Looks", parameters: { required: ["a"], n: 1 } },
];
const call = { name: "look", args: { a: "Lake Saimaa", b: "now" } };
const lookedUp = [
  chat[0],
  { role: "assistant", content: "", call },
  { role: "tool", content: "It is big." },
];

test("tools and what came of them are written as in the template", () => {
  const messages = [system, ...lookedUp].map(({ call: c, ...message }) => ({
    ...message,
    ...(c && { tool_calls: [{ name: c.name, arguments: c.args }] }),
  }));
  for (const from of [0, 1])
    // With instructions and without.
    assert.equal(
      written([system, ...lookedUp].slice(from), { tools }),
      official(messages.slice(from), false, tools),
    );
});

test("a call is read back as it was written", () => {
  const text = written(lookedUp.slice(0, 2));
  const ids = letters.encode(
    text.slice(text.indexOf("<tool_call>"), text.indexOf("</tool_call>") + 12),
  ).ids;
  const read = (part) => readAnswer(letters, answered(part));
  assert.deepEqual(read(ids), { thought: "", content: "", call });
  // Until it is complete there is nothing to show.
  assert.deepEqual(read(ids.slice(0, 30)), { thought: "", content: "" });
});

test("thoughts stay while a question is worked on, and go after it", () => {
  for (const think of [true, false]) {
    // Without being asked to, it begins a thought of its own.
    const ids = [...(think ? [] : [thinkStart]), 72, thinkEnd, 33];
    const tokens = answered(ids, think);
    const messages = [chat[0], { ...lookedUp[1], tokens }, lookedUp[2]];
    const now = conversationIds(letters, { messages, think });
    assert.ok(now.join().includes(tokens.join()));
    messages.push(chat[2]);
    const later = conversationIds(letters, { messages });
    assert.ok(!later.join().includes(ids.join()));
    assert.ok(letters.decode(later).includes("<function=look>"));
  }
});

test("the oldest questions go when a conversation gets too long", () => {
  const note = { role: "system", content: "It is late." };
  const messages = [system, ...chat.slice(0, 2), note, chat[2]];
  const ids = (list) => conversationIds(letters, { messages: list });
  const all = ids(messages);
  const last = ids([system, note, chat[2]]);
  const fit = (room) => conversationIds(letters, { messages }, room);
  assert.deepEqual(fit(all.length), all);
  assert.deepEqual(fit(all.length - 1), last);
  assert.equal(fit(last.length - 1), undefined);
});

test("thoughts are kept apart from the answer", () => {
  const ids = (text) => letters.encode(text).ids;
  const read = (part, think) => readAnswer(letters, answered(part, think));
  const hm = ids("Hm.");
  const yes = ids("\nYes");
  const none = { thought: "", content: "" };
  assert.deepEqual(read(ids("Yes"), false), { thought: "", content: "Yes" });
  assert.deepEqual(read(hm, true), { thought: "Hm.", content: "" });
  assert.deepEqual(read([], true), none);
  assert.deepEqual(read([], false), none);
  assert.deepEqual(read([thinkStart], false), none);
  assert.deepEqual(read([thinkEnd], true), none);
  assert.deepEqual(read([thinkEnd, ...yes], true), {
    thought: "",
    content: "Yes",
  });
  const both = { thought: "Hm.", content: "Yes" };
  assert.deepEqual(read([...hm, thinkEnd, ...yes], true), both);
  // LFM3 sometimes thinks without being asked to.
  assert.deepEqual(read([thinkStart, ...hm], false), {
    thought: "Hm.",
    content: "",
  });
  assert.deepEqual(read([thinkStart, ...hm, thinkEnd, ...yes], false), both);
});

const models = join(import.meta.dirname, "../models");
const missing = !existsSync(join(models, "tokenizer.json"));
test("the real tokenizer agrees", { skip: missing && "no models/" }, () => {
  const json = (name) => JSON.parse(readFileSync(join(models, name), "utf8"));
  const tokenizer = new Tokenizer(
    json("tokenizer.json"),
    json("tokenizer_config.json"),
  );
  const whole = tokenizer.encode(official(chat, false), {
    add_special_tokens: false,
  }).ids;
  assert.deepEqual(conversationIds(tokenizer, { messages: chat }), whole);
  assert.ok(whole.includes(thinkStart) && whole.includes(thinkEnd));
});

test("fitting many turns tokenizes each message only once", () => {
  const notes = [
    { role: "system", content: "Note 1" },
    { role: "system", content: "Note 2" },
  ];
  const tail = [...notes, chat[2]];
  const messages = [
    system,
    ...Array(200).fill(chat.slice(0, 2)).flat(),
    ...tail,
  ];
  const wanted = conversationIds(letters, {
    messages: [system, ...tail],
    tools,
  });
  let calls = 0;
  const tokenizer = {
    encode(text) {
      calls++;
      return letters.encode(text);
    },
  };
  assert.deepEqual(
    conversationIds(tokenizer, { messages, tools }, wanted.length),
    wanted,
  );
  assert.ok(calls < messages.length * 3);
});
