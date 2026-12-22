// Fixed inputs make it possible to repeat a run with the other engine mode.
export const prompts = [
  [
    "JSON",
    'Output only a JSON array with 40 objects. Use consecutive ids and names, like [{"id":1,"name":"Item 1"},{"id":2,"name":"Item 2"}].',
  ],
  [
    "JavaScript",
    "Write a JavaScript function to sort a list of objects by a given field. Include usage examples and explain the code in detail.",
  ],
  [
    "Story",
    "Write a 400-word story about a painter on a Norwegian island and a storm at sea. Use vivid language.",
  ],
];
export const limit = 128;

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
