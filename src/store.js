// Keeps the big files on the device, in the browser's Cache Storage. A file is
// kept in pieces, so an interrupted download goes on where it stopped. Pieces
// are named after their SHA-256 and checked as they arrive: nothing has to read
// the whole model to check it, and a new version never mixes with an old one.
export const pieceSize = 8 * 2 ** 20;
const root = "https://kept.invalid/"; // Only a name; nothing is fetched there.
const nameOf = (hash) => root + hash;

export const openStore = (name = "lfm3-webgpu") => caches.open(name);

// The names of everything kept, to look files up in without asking each time.
export const namesIn = async (store) =>
  new Set((await store.keys()).map((request) => request.url));

// Bytes of the file that are here, counted from its start without holes.
export function kept(names, file, size = pieceSize) {
  let i = 0;
  while (i < file.pieces.length && names.has(nameOf(file.pieces[i]))) i++;
  return Math.min(file.size, i * size);
}

// Reading several pieces at once is faster than one after another. All at once
// would need the memory for the file twice.
const atOnce = 6;

export async function read(store, file) {
  const bytes = new Uint8Array(file.size);
  let next = 0;
  const readOn = async () => {
    while (next < file.pieces.length) {
      const i = next++;
      const piece = await store.match(nameOf(file.pieces[i]));
      if (!piece) throw Error(`${file.name} is not complete`);
      const part = new Uint8Array(await piece.arrayBuffer());
      // All pieces are equally long, except the last one.
      const isLast = i === file.pieces.length - 1;
      bytes.set(part, isLast ? file.size - part.length : i * part.length);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, readOn));
  return bytes;
}

const problem = (name, message) => Object.assign(Error(message), { name });
const hashOf = async (bytes) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

// Downloads what is missing of a file. `onBytes` gets the size of each arrival,
// or less than zero when a damaged piece has to come again.
export async function download(
  store,
  file,
  { url = file.url, size = pieceSize, signal, onBytes = () => {} } = {},
) {
  const start = kept(await namesIn(store), file, size);
  if (start === file.size) return;
  const reply = await fetch(url, {
    signal,
    cache: "no-store",
    headers: start ? { Range: `bytes=${start}-` } : {},
  });
  if (!reply.ok)
    throw problem("ServerError", `the server answered ${reply.status}`);
  // A server that can't continue sends everything again; pass over the start.
  let skip = reply.status === 206 ? 0 : start;
  let next = start / size;
  let piece;
  let filled = 0;
  const begin = () => {
    const rest = Math.max(0, file.size - next * size); // None at the end.
    piece = new Uint8Array(Math.min(size, rest));
    filled = 0;
  };
  begin();
  for await (const chunk of chunks(reply.body)) {
    const passed = Math.min(skip, chunk.length);
    skip -= passed;
    let data = chunk.subarray(passed);
    if (data.length) onBytes(data.length);
    while (data.length) {
      if (next === file.pieces.length)
        throw problem("DamagedError", `${file.name} is longer than expected`);
      const part = data.subarray(0, piece.length - filled);
      piece.set(part, filled);
      filled += part.length;
      data = data.subarray(part.length);
      if (filled < piece.length) break;
      if ((await hashOf(piece)) !== file.pieces[next]) {
        onBytes(-piece.length);
        throw problem("DamagedError", `${file.name} arrived damaged`);
      }
      signal?.throwIfAborted();
      await store.put(nameOf(file.pieces[next]), new Response(piece));
      next++;
      begin();
    }
  }
  // A connection that closes early is not always an error to `fetch`.
  if (next < file.pieces.length)
    throw problem("NetworkError", "the connection closed early");
}

// Safari can't loop over a stream directly.
async function* chunks(body) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

// Deletes everything that isn't part of `files`.
export async function tidy(store, files) {
  const used = new Set(files.flatMap((f) => f.pieces).map(nameOf));
  for (const name of await namesIn(store))
    if (!used.has(name)) await store.delete(name);
}
