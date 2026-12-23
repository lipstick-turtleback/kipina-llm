import { Lfm3, TooLongError } from "kipina-llm";

import { benchmark, metrics } from "./bench.js";

const instructions = [
  { role: "system", content: "Answer briefly and kindly." },
];
let messages = [...instructions];
let lfm;
let active;

async function start(drafter, signal) {
  let last = -Infinity;
  lfm = await Lfm3.load({
    drafter,
    signal,
    onProgress({ loaded, total }) {
      const now = performance.now();
      if (now - last < 80 && loaded < total) return;
      last = now;
      postMessage({ type: "progress", loaded, total });
    },
  });
  await lfm.prepare(instructions);
  postMessage({ type: "ready" });
}

async function chat({ content, think, draftLength }, signal) {
  const user = { role: "user", content };
  const started = performance.now();
  let first, last, answer;
  let sent = -Infinity;
  try {
    for await (answer of lfm.chat([...messages, user], {
      think,
      draftLength,
      signal,
    })) {
      last = performance.now();
      first ??= last;
      if (last - sent < 32) continue;
      sent = last;
      postMessage({
        type: "text",
        content: answer.content,
        thought: answer.thought,
      });
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  }
  // Keep the exact token IDs in this worker so follow-ups can reuse GPU state.
  if (answer?.content) messages.push(user, answer);
  const tokens = (answer?.tokens.length ?? 0) - (think ? 1 : 2);
  postMessage({
    type: "done",
    content: answer?.content ?? "",
    thought: answer?.thought ?? "",
    stopped: signal.aborted,
    stats: metrics(started, first, last, Math.max(tokens, 0)),
  });
}

self.onmessage = async ({ data }) => {
  if (data.type === "stop") return active?.abort();
  if (active) return;
  if (data.type === "reset") {
    messages = [...instructions];
    return;
  }
  active = new AbortController();
  try {
    if (data.type === "load") {
      messages = [...instructions, ...data.history];
      await start(data.drafter, active.signal);
    } else if (data.type === "bench")
      await benchmark(lfm, data, active.signal, (message) =>
        postMessage(message),
      );
    else if (data.type === "chat") await chat(data, active.signal);
  } catch (error) {
    postMessage({
      type: "error",
      message:
        error instanceof TooLongError
          ? "That prompt is too long. Shorten it and try again."
          : error.name === "QuotaExceededError"
            ? "Not enough browser storage. Free up space or try a regular window, then resume the download."
            : error.message || "The engine stopped. Reload and try again.",
      aborted: active.signal.aborted,
    });
  } finally {
    active = undefined;
  }
};
