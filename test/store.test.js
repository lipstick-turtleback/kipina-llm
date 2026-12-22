import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";
import { download, kept, namesIn, read, tidy } from "../src/store.js";

// Cache Storage, as much of it as store.js uses.
class Store {
  all = new Map();
  keys = async () => [...this.all.keys()].map((url) => ({ url }));
  put = async (name, reply) => void this.all.set(name, await reply.blob());
  match = async (name) =>
    this.all.has(name) ? new Response(this.all.get(name)) : undefined;
  delete = async (name) => this.all.delete(name);
}
const pieceSize = 2 ** 20; // Smaller than usual.
const body = Buffer.from(
  Uint8Array.from({ length: pieceSize * 2.5 }, (_, i) => (i * 7) % 251),
);
const file = {
  name: "model",
  size: body.length,
  pieces: [0, 1, 2].map((i) =>
    createHash("sha256")
      .update(body.subarray(i * pieceSize, (i + 1) * pieceSize))
      .digest("hex"),
  ),
};
const here = async (store) => kept(await namesIn(store), file, pieceSize);

// `answer` gets the first byte asked for and the reply to fill in.
async function serve(t, answer) {
  const asked = [];
  const s = createServer((req, res) => {
    const from = Number(/\d+/u.exec(req.headers.range ?? "")?.[0] ?? 0);
    asked.push(from);
    answer(from, res);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return { url: `http://127.0.0.1:${s.address().port}/`, asked };
}
async function get(store, url, options) {
  let bytes = 0;
  const onBytes = (n) => {
    bytes += n;
  };
  await download(store, file, { url, size: pieceSize, onBytes, ...options });
  return bytes;
}
const whole = async (store) =>
  assert.ok(Buffer.from(await read(store, file)).equals(body));

test("a broken download goes on where it stopped", async (t) => {
  const store = new Store();
  let breaks = true;
  const { url, asked } = await serve(t, (from, res) => {
    res.writeHead(from ? 206 : 200, { "Content-Length": body.length - from });
    if (!breaks) return res.end(body.subarray(from));
    res.write(body.subarray(0, 1.5 * pieceSize), () => res.destroy());
  });
  await assert.rejects(get(store, url));
  assert.equal(await here(store), pieceSize);
  await assert.rejects(read(store, file), /not complete/u);
  breaks = false;
  assert.equal(await get(store, url), body.length - pieceSize);
  assert.deepEqual(asked, [0, pieceSize]);
  await whole(store);
  assert.equal(await get(store, url), 0);
  assert.equal(asked.length, 2); // Nothing was missing, so nothing was asked.
});

test("a server that can't continue still completes the file", async (t) => {
  const store = new Store();
  const { url } = await serve(t, (_from, res) => res.end(body));
  await get(store, url);
  await store.delete(`https://kept.invalid/${file.pieces[2]}`);
  assert.equal(await get(store, url), body.length - 2 * pieceSize);
  await whole(store);
});

test("a damaged piece is not kept, and those before it are", async (t) => {
  const store = new Store();
  const bad = Buffer.from(body);
  bad[pieceSize + 5] ^= 1;
  const { url } = await serve(t, (_from, res) => res.end(bad));
  let counted = 0;
  await assert.rejects(
    get(store, url, {
      onBytes: (n) => {
        counted += n;
      },
    }),
    { name: "DamagedError" },
  );
  assert.equal(await here(store), pieceSize);
  assert.ok(counted < 2 * pieceSize); // The damaged one doesn't count.
});

test("long, short and refused files are errors", async (t) => {
  const long = await serve(t, (_from, res) =>
    res.end(Buffer.concat([body, body])),
  );
  await assert.rejects(get(new Store(), long.url), { name: "DamagedError" });
  const short = await serve(t, (_from, res) => res.end("<html>"));
  await assert.rejects(get(new Store(), short.url), { name: "NetworkError" });
  const refused = await serve(t, (_from, res) => res.writeHead(404).end());
  await assert.rejects(get(new Store(), refused.url), { name: "ServerError" });
});

test("a paused download keeps its whole pieces", async (t) => {
  const store = new Store();
  const pause = new AbortController();
  const { url } = await serve(t, (_from, res) => {
    res.write(body.subarray(0, 1.5 * pieceSize)); // And then nothing more.
  });
  let bytes = 0;
  await assert.rejects(
    get(store, url, {
      signal: pause.signal,
      onBytes: (n) => {
        bytes += n;
        if (bytes === 1.5 * pieceSize) setTimeout(() => pause.abort(), 50);
      },
    }),
    { name: "AbortError" },
  );
  assert.equal(await here(store), pieceSize);
});

test("tidying leaves only the files in use", async () => {
  const store = new Store();
  const used = `https://kept.invalid/${file.pieces[0]}`;
  await store.put(used, new Response("a"));
  await store.put("https://kept.invalid/old", new Response("b"));
  await tidy(store, [file]);
  assert.deepEqual([...store.all.keys()], [used]);
  await tidy(store, []);
  assert.equal(store.all.size, 0);
});
