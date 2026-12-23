// Both lengths and both engine modes use the same inputs.
export const lengths = { Extended: 512, Quick: 128 };
export const drafts = ["Auto", 2, 3, 4, 5, 6, 7, 8, 9];

export function emptyResults() {
  const modes = ["plain", ...drafts];
  return Object.fromEntries(
    Object.keys(lengths).map((length) => [
      length,
      Object.fromEntries(modes.map((mode) => [mode, {}])),
    ]),
  );
}

export const prompts = [
  [
    "JSON",
    `Generate a JSON array of 60 hourly weather readings for a coastal station. Return only the array, without Markdown or commentary. Each object must have the same five fields in the same order. Use consecutive integer IDs starting at 1. Start at midnight UTC on June 1, 2026 and advance the timestamp by exactly one hour per reading. Use whole numbers for temperature in degrees Celsius and wind speed in km/h. Set rain to true every fourth hour and false otherwise.

Continue from these first two readings, including them in the output.
[
  {"id":1,"time":"2026-06-01T00:00Z","temp":12,"wind":8,"rain":false},
  {"id":2,"time":"2026-06-01T01:00Z","temp":11,"wind":9,"rain":false}`,
  ],
  [
    "JavaScript",
    `Write a complete JavaScript module for a small library lending books. Use a class with private fields and no dependencies. Each book has a unique ISBN, a title and an author. A reader can borrow at most three books at once. If a book is checked out, another reader can join a waiting list. On return, lend it to the first eligible reader in the queue.

Implement methods to add a book, search by title, borrow, join the queue, return a book and list a reader’s loans. Reject unknown books, duplicate ISBNs and duplicate queue entries with clear errors. Explain how each method works in a short comment above it. Include a runnable example with three readers and four books. Finish with at least eight assertions covering the normal flow and error cases. Output the full source code in one JavaScript code block.`,
  ],
  [
    "Story",
    `Write a 900-word short story set on a small Norwegian island in the last week of summer. A painter arrives on the morning ferry to finish a portrait of a retired lighthouse keeper. The keeper insists on sitting with his back to the sea. Halfway through the sitting, a storm cuts the island off from the mainland and the painter notices a moving light in the window of the abandoned lighthouse.

Tell the story in the first person from the painter’s perspective. Open with a scene on the ferry. Use dialogue to reveal why the keeper left his job, without explaining the mystery too early. Describe how the colours on the painter’s palette change as the storm approaches. End the next morning with the finished portrait and a detail the painter cannot remember adding. Write the story itself, without a title, outline or introduction.`,
  ],
];

export function metrics(start, first, last, tokens) {
  if (!tokens) return;
  return {
    tokens,
    first: Math.round(first - start),
    speed:
      tokens > 1 && last > first
        ? Math.round(((tokens - 1) * 1000) / (last - first))
        : null,
  };
}

export async function benchmark(lfm, { length, draftLength }, signal, send) {
  for (const [label, content] of prompts) {
    const report = (tokens) => send({ type: "running", label, tokens });
    report(0);
    const started = performance.now();
    let sent = started;
    let first, last, answer;
    for await (answer of lfm.chat([{ role: "user", content }], {
      signal,
      draftLength,
      maxTokens: lengths[length],
    })) {
      last = performance.now();
      first ??= last;
      if (last - sent >= 250) {
        report(answer.tokens.length - 2);
        sent = last;
      }
    }
    const stats = metrics(started, first, last, answer.tokens.length - 2);
    send({ type: "result", label, stats });
  }
  send({ type: "finished" });
}
