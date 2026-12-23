import {
  firstTurnEnd,
  lastTurnEnd,
  stop,
  thinkEnd,
  thinkStart,
} from "./conversation.js";

// How many tokens it may think: when asked to, and when it does so unasked.
const asked = 1500;
const unasked = 200;

// Writes an answer, a few tokens at a time. LFM3 can think in circles until
// there is no room left. So after a while its thought is closed for it, and it
// goes on with the answer, for which at least half of the room is kept.
export async function* writeAnswer(
  model,
  ids,
  { think, max = Infinity, signal, draftLength } = {},
) {
  const room = model.capacity - ids.length;
  const most = Math.min(think ? asked : unasked, Math.floor(room / 2));
  const written = [];
  let thinking = Boolean(think);
  // Other chats begin with the same instructions. And the next question comes
  // without the thoughts, so then it goes on from the end of this question.
  const keep = [firstTurnEnd(ids), ...(think ? [lastTurnEnd(ids)] : [])];
  for await (const fresh of model.write(ids, {
    stop,
    max,
    keep,
    signal,
    draftLength,
  })) {
    if (!written.length && fresh[0] === thinkStart) thinking = true;
    written.push(...fresh);
    if (fresh.includes(thinkEnd)) thinking = false;
    yield fresh;
    if (thinking && written.length >= most) break;
  }
  const left = max - written.length - 1;
  if (!thinking || written.length < most || left <= 0) return;
  written.push(thinkEnd);
  yield [thinkEnd];
  yield* model.write([...ids, ...written], {
    stop,
    max: left,
    signal,
    draftLength,
  });
}
