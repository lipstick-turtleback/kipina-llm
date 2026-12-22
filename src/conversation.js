// Writes a conversation the way LFM3 was trained to read it. This is Liquid's
// chat template (test/chat-template.jinja), as far as it is needed here.
export const stop = 124900; // <|im_end|>
export const thinkStart = 124901; // <think>
export const thinkEnd = 124902; // </think>

const turn = (role, text) => `<|im_start|>${role}\n${text}<|im_end|>\n`;

// JSON with spaces, as Python writes it.
function json(value) {
  if (Array.isArray(value)) return `[${value.map(json).join(", ")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .map(([key, v]) => `${JSON.stringify(key)}: ${json(v)}`)
      .join(", ")}}`;
  return JSON.stringify(value);
}

const callText = ({ name, args }) =>
  `<tool_call>\n<function=${name}>\n${Object.entries(args)
    .map(([key, value]) => `<parameter=${key}>\n${value}\n</parameter>\n`)
    .join("")}</function>\n</tool_call>`;

// The messages are
//   { role: "system", content }                the instructions, or a note later
//   { role: "user", content }
//   { role: "assistant", content, call, tokens }    what LFM3 wrote
//   { role: "tool", content }                       what came of its `call`
//
// `tokens` are those that LFM3 wrote, from its first <think> on. With them it
// needn't read its own words again. Its thoughts are left out once the next
// question is there, as in the template.
export function conversationIds(tokenizer, { messages, tools, think }) {
  const encode = (text) =>
    tokenizer.encode(text, { add_special_tokens: false }).ids;
  const instructed = messages[0]?.role === "system";
  const about = [
    instructed && messages[0].content,
    tools?.length && `<tools>\n${tools.map(json).join("\n")}\n</tools>`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const ids = encode(`<|startoftext|>${about ? turn("system", about) : ""}`);
  const question = messages.findLastIndex((m) => m.role === "user");
  messages.forEach(({ role, content, call, tokens }, i) => {
    if (i === 0 && instructed) return;
    if (role === "tool")
      ids.push(
        ...encode(
          turn("tool", `<tool_response>\n${content}\n</tool_response>`),
        ),
      );
    else if (role !== "assistant") ids.push(...encode(turn(role, content)));
    else {
      const asIs = tokens && (i > question || !thoughtsIn(tokens));
      ids.push(
        ...encode("<|im_start|>assistant\n"),
        ...(asIs
          ? tokens
          : encode(`<think></think>${content}${call ? callText(call) : ""}`)),
        ...encode("<|im_end|>\n"),
      );
    }
  });
  ids.push(
    ...encode(`<|im_start|>assistant\n<think>${think ? "" : "</think>"}`),
  );
  return ids;
}

// Whether an answer has thoughts. Sometimes LFM3 thinks first even when it
// wasn't asked to, after the empty <think></think>.
const wasAsked = (tokens) => tokens[1] !== thinkEnd;
const thoughtsIn = (tokens) =>
  wasAsked(tokens) || tokens[2] === thinkStart || tokens.includes(thinkEnd, 2);

// Where the first and the last turn before the answer end, or nothing. The first
// are the instructions: every chat begins with them.
export const firstTurnEnd = (ids) => ids.indexOf(stop) + 2; // With a new line.
export const lastTurnEnd = (ids) => ids.lastIndexOf(stop) + 2;

// Forgets the oldest questions when a conversation gets too long to read, but
// not the instructions. Returns nothing when even the last question alone is.
export function fittingIds(tokenizer, { messages, ...rest }, room) {
  const instructions = messages[0]?.role === "system" ? [messages[0]] : [];
  let others = messages.slice(instructions.length);
  for (;;) {
    const all = [...instructions, ...others];
    const ids = conversationIds(tokenizer, { ...rest, messages: all });
    if (ids.length <= room) return ids;
    const first = others.findIndex((m) => m.role === "user");
    let next = others.findIndex((m, i) => i > first && m.role === "user");
    if (next < 0) return;
    // A note belongs to the question after it.
    while (others[next - 1].role === "system") next--;
    others = others.slice(next);
  }
}

// Splits what LFM3 wrote into its thoughts, its answer and the tool it calls.
export function readAnswer(tokenizer, tokens) {
  const text = (ids) =>
    // A character can be spread over tokens; don't show half of one.
    // The tokenizer refuses an empty list.
    ids.length ? tokenizer.decode(ids).replace(/\uFFFD+$/u, "") : "";
  const written = tokens.slice(wasAsked(tokens) ? 1 : 2);
  if (!thoughtsIn(tokens))
    return { thought: "", ...readCall(text(written).trimStart()) };
  const end = written.lastIndexOf(thinkEnd);
  const from = written[0] === thinkStart ? 1 : 0;
  return {
    thought: text(written.slice(from, end < 0 ? undefined : end)).trim(),
    ...readCall(end < 0 ? "" : text(written.slice(end + 1)).trim()),
  };
}

function readCall(text) {
  const at = text.indexOf("<tool_call>");
  if (at < 0) return { content: text };
  const [, name, inside] =
    /<function=([\w.-]+)>(.*?)<\/function>/su.exec(text.slice(at)) ?? [];
  const args = {};
  for (const [, key, value] of (inside ?? "").matchAll(
    /<parameter=([\w.-]+)>\n?(.*?)\n?<\/parameter>/gsu,
  ))
    args[key] = value;
  return {
    content: text.slice(0, at).trim(),
    ...(name && { call: { name, args } }),
  };
}
