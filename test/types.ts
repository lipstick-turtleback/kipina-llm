// Never run: npm run check looks whether the types fit how the package is used.
import { findProblem, Lfm3, type Message, TooLongError } from "kipina-llm";
import { filesFor, kept, namesIn, openStore, read } from "kipina-llm/files";
import type { Problem } from "kipina-llm/support";

const problem: Problem | undefined = await findProblem();
if (problem === "no-webgpu") throw Error(problem);

const lfm = await Lfm3.load({
  drafter: false,
  onProgress: ({ loaded, total }) => console.log(loaded / total),
});
const messages: Message[] = [
  { role: "system", content: "Be brief." },
  { role: "user", content: "Hello" },
];
const withDraft = await Lfm3.load();
withDraft.chat(messages, { draftLength: 3 });
// @ts-expect-error DSpark supports at most nine positions
withDraft.chat(messages, { draftLength: 10 });
await withDraft.dispose();
await lfm.prepare(messages.slice(0, 1));
try {
  for await (const answer of lfm.chat(messages, {
    think: true,
    signal: new AbortController().signal,
  })) {
    const text: string = answer.thought + answer.content;
    console.log(text, answer.call?.args.place, answer.tokens.length);
    messages.push(answer);
  }
} catch (error) {
  if (!(error instanceof TooLongError)) throw error;
}
// @ts-expect-error A message needs its content.
messages.push({ role: "user" });
await lfm.dispose();

const store = await openStore();
const here = await namesIn(store);
if (filesFor().every((file) => kept(here, file) === file.size))
  await Lfm3.load({ file: (file) => read(store, file) });
