# How the engine works

This explains how LFM3 turns a question into an answer inside a browser tab, and
how a second, smaller AI, the drafter, was added to make it faster. The code is
in [src](../src), and the graphs come from
[scripts/make-graphs.py](../scripts/make-graphs.py).

All times are from an M4 with 16 GB, in Chrome, in December 2026.

1. [In short](#in-short)
2. [LFM3, the model](#lfm3-the-model)
3. [ONNX Runtime, the engine](#onnx-runtime-the-engine)
4. [What is changed in LFM3's graph](#what-is-changed-in-lfm3s-graph)
5. [The idea of a drafter](#the-idea-of-a-drafter)
6. [DSpark, the drafter](#dspark-the-drafter)
7. [Bringing DSpark to the browser](#bringing-dspark-to-the-browser)
8. [One step with the drafter](#one-step-with-the-drafter)
9. [Making short reads fast](#making-short-reads-fast)
10. [Deciding when to guess](#deciding-when-to-guess)
11. [Starting sooner](#starting-sooner)
12. [Is it still LFM3?](#is-it-still-lfm3)
13. [What didn't help, and what is left](#what-didnt-help-and-what-is-left)
14. [Changing it](#changing-it)

## In short

LFM3 reads a text and says which token comes next. A token is a word or a part of
one. That token is added to the text, and it goes again, about 65 times a second.

Each time, the graphics chip has to go through nearly all of the model's 1.1 GB.
Reading four tokens at once takes 22 ms, and one takes 15: the weights are fetched
only once for all of them. A drafter makes use of that: it guesses the next few
tokens, and LFM3 checks them all in one go.

```mermaid
flowchart LR
  T[Last token] --> D[Drafter guesses<br>up to 9 tokens<br>11 ms]
  D --> P[Pace picks how many<br>are worth checking]
  P --> L[LFM3 reads them all<br>at once<br>22 to 31 ms]
  L --> K[Keep the guesses that<br>LFM3 would have written,<br>and one token of its own]
  K --> T
```

## LFM3, the model

[LFM3 1.7B](https://huggingface.co/LiquidAI/LFM3-1.7B) is by Liquid AI. Most
language models are a stack of equal attention layers. LFM3 mixes three kinds:

| Layers | Kind              | Looks back at |
| -----: | ----------------- | ------------- |
|     13 | Short convolution | 6 tokens      |
|      5 | Local attention   | 256 tokens    |
|      6 | Global attention  | everything    |

That is 24 layers with 1.73 billion weights. They take turns: every other layer or
so is a convolution, and the attention layers between them switch from global to
local and back. A convolution is cheap
and good at what stands close together, such as grammar and spelling. Attention
is needed for what was said further back.

| Number                    |                                         |
| ------------------------- | --------------------------------------: |
| Tokens it knows           |                                 128,000 |
| Width                     |                 2,048 numbers per token |
| Heads in attention        | 16 for questions, 4 for keys and values |
| Inner width of the MLP    |                                   7,680 |
| Longest text              |              262,144 tokens; 4,096 here |
| Size of the 4-bit weights |                                  1.1 GB |

### Through the model

1. **Tokens become numbers.** Each token picks its row in a table of 128,000 rows
   of 2,048 numbers.
2. **24 layers** change these numbers, one after another. Each adds its result to
   what came in. The numbers are normalized before and after each part, which
   Liquid calls sandwich norm.
3. **Numbers become a token.** The result is compared with all 128,000 rows of the
   same table. The row that fits best is the next token.

### A layer

Every layer has two parts: a convolution or attention, and then an MLP.

- **Convolution.** One matrix makes three sets of 2,048 numbers: _a_, _b_ and _c_.
  A small filter goes over _a_ × _c_, for each of the 2,048 numbers separately,
  and looks at the token and the 6 before it. The outcome is multiplied by _b_.
  So the model itself decides what passes: this is a gate.
- **Attention.** Each token asks a question (query), and all earlier tokens have
  a label (key) and content (value). What fits the question is mixed into the
  answer. Four queries share each key and value, which makes the memory four
  times smaller. Each of the 16 heads has a gate as well: 16 more numbers from
  the matrix of the queries.
- **MLP.** Two matrices widen the 2,048 numbers to 7,680, one of them as a gate,
  and a third narrows them again. Here is about 60% of all weights, and so most
  of the time.

Where a token stands in the text is turned into the keys and queries as an angle
(RoPE). Global layers turn only half of the numbers, and more slowly than local
ones do.

### What it remembers

Reading the whole text again for each token would be far too slow. So LFM3 keeps:

- of attention: the keys and values of every token. For 11 layers and 4,096
  tokens, that is 92 MB.
- of convolutions: the last 6 inputs, 24 KB for each of the 13 layers.

Most language models have nothing like the second, and it made the drafter harder.
More about that [below](#undoing-a-wrong-guess).

### Always the best token

This engine always takes the token with the highest score. Liquid's advice for
chats is close to that: a temperature of 0.1. It also makes the check of a guess
simple: it is right if it is the same token.

## ONNX Runtime, the engine

[ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) by Microsoft runs
models in a browser. A model has two parts:

- a **graph**: the list of calculations, and which result goes where. LFM3's has
  about 500 of them and is 0.2 MB.
- the **weights**: the numbers it learned, 1.1 GB.

The browser downloads LFM3's weights as
[onnx-community](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX) publishes
them, and the graphs are my own.

ONNX Runtime itself is C++, compiled to WebAssembly. It runs in a worker, so that
the page never freezes. For each kind of calculation it writes a small program
for the graphics chip, a shader, and starts it through WebGPU.

### Weights of 4 bits

Each weight has only 4 bits: a number from 0 to 15. Every 32 of them share a
scale of 16 bits, and a zero point: which of the 16 numbers means nothing. The
model is little more than a quarter of the size it would have with 16 bits.
That also makes it faster, for the time goes mostly into fetching weights from
memory.

The calculation for this is `MatMulNBits`. LFM3 has 143 of them, and nearly all
of the time is spent there.

### One token, in milliseconds

I looked at when work is sent to the graphics chip and when results come
back:

|       Time | What happens                                                     |
| ---------: | ---------------------------------------------------------------- |
|   0 to 3.5 | The processor sends about 25 packages of work                    |
| 0.5 to ~15 | The graphics chip calculates. It starts while more is on its way |
|        ~15 | One number comes back: the next token                            |

The graphics chip is busy nearly all of the time. In about 14 ms it reads 1.1 GB,
some 75 GB a second, which is a good part of what the memory of an M4 can deliver
(120 GB a second). So one token at a time can't get much faster on this computer.
Reading more tokens at once can, and that is the drafter's chance.

## What is changed in LFM3's graph

`make-graphs.py` makes two graphs from the published one. `plain.onnx` is for
LFM3 alone, `verify.onnx` for LFM3 with the drafter.

**In both:**

- **No mask.** The published graph can read several texts of different lengths. The
  engine has one, so all calculations about padding are gone.
- **Fixed memory.** The published graph makes new, longer buffers for keys and
  values at each step. Here attention writes into buffers for 4,096 tokens that
  are made once.
- **The best token is found on the graphics chip.** Otherwise 128,000 scores would
  have to come back each time.

The last one took two attempts. ONNX Runtime's `ArgMax` goes through a row in one
long loop on a single thread, about 8 ms for 128,000 scores. So the scores are
divided into 400 groups of 320, which are searched at the same time.

My first version did that with `ArgMax` for each group. But its result has 64-bit
numbers, WebGPU has none, and ONNX Runtime quietly gave the next steps to the
processor. Each token went back and forth three times. Now the graph finds the
highest score, marks where it is, and takes the first marked place. That needs
only 32-bit numbers, and only the finished token comes back:

|                        | Round trips |         LFM3 alone |
| ---------------------- | ----------: | -----------------: |
| `ArgMax`               |           3 | 63 tokens a second |
| Marking the best place |           1 | 68 tokens a second |

**Only in `verify.onnx`:**

- It answers for each of the tokens it reads, not only for the last.
- It returns more of the convolutions' memory, to be able to go back.
- It returns what five of its layers think of each token: the drafter needs that.

## The idea of a drafter

The method is called speculative decoding. Say LFM3 has written "The capital of",
and the drafter guesses "Finland is Helsinki and". LFM3 reads "of" and the four
guesses at once, and says for each what it would have written next:

| LFM3 reads | LFM3 would go on with | The guess was |           |
| ---------- | --------------------- | ------------- | --------- |
| of         | Finland               | Finland       | right     |
| Finland    | is                    | is            | right     |
| is         | Helsinki              | Helsinki      | right     |
| Helsinki   | .                     | and           | wrong     |
| and        | it                    |               | of no use |

Three guesses were right. At the fourth, LFM3 has already said what it wants
instead. So this one step gives four tokens: "Finland is Helsinki."

Even if all guesses are wrong, there is still one new token. And every token is
LFM3's own choice: the drafter changes the speed, not the text.

## DSpark, the drafter

[LFM3-1.7B-DSpark](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF) is by
Liquid AI as well, trained for exactly this LFM3. It is 193 MB. Four things make
it special.

**It reads LFM3's thoughts.** A small model that sees only the text would guess
badly. DSpark gets what LFM3 calculated for each token: the results of its layers
2, 6, 10, 18 and 22 (counted from 0). That is 5 × 2,048 numbers, which a matrix
turns into 2,048.

**It guesses all at once.** By default it gets the last token and eight blanks (`<|pad|>`),
and fills in nine places in one go, through 5 layers of attention. The places see
the whole text and also each other. A small model that writes one token at a time
would need nine rounds.

**It corrects neighbours.** Places that are filled in at the same time don't know
what the others chose. "New York" and "Los Angeles" can become "New Angeles". So
there is a second, small table: how well does each token go after each other one?
For 128,000 × 128,000 pairs it would be huge, so each token has 256 numbers for
"before" and 256 for "after", and multiplying these gives the score.

**It knows how sure it is.** For each guess it says how likely it is to be right.

```mermaid
flowchart TB
  F[What LFM3 thought of the text<br>5 × 2,048 numbers a token] --> M[Matrix to 2,048]
  M --> KV[Keys and values of the text,<br>kept for the next guess]
  B[Last token and 8 blanks] --> A[5 layers of attention and MLP]
  KV --> A
  A --> H[Scores for 128,000 tokens<br>with LFM3's own table]
  H --> S[Shortlist: 32 for each place]
  S --> N[Which goes well after which:<br>32 × 32 for each place]
  A --> C[How sure it is]
  S --> C
  N --> G[Best chain of 9 guesses]
  C --> G
```

## Bringing DSpark to the browser

I found no version of DSpark for browsers, only a GGUF file. It needed three
things.

### The weights, sorted while loading

GGUF also has 4 bits for each weight and one scale for 32 of them, but in another
order. It puts the scale in front of its 16 bytes, and byte _i_ holds the weights
_i_ and _i_ + 16. ONNX Runtime wants all scales apart, and each weight next to
the one that follows it, two in a byte.

[drafter-weights.js](../src/drafter-weights.js) reads four bytes at a time.
It swaps pairs of 4-bit numbers using XOR and shifts, then writes the scale
and reordered weights in a single pass. The original weights keep their exact
values. [dspark.json](../graphs/dspark.json) describes the output layout.

### Would WebAssembly help?

ONNX Runtime already uses WebAssembly and WebGPU. The separate CPU step worth
testing was conversion of the DSpark weights. An experimental C kernel used
128-bit Wasm SIMD shifts and a byte shuffle to repack one block at a time.
It staged 4,096 blocks per call so the test included the cost of copying the
input into Wasm memory.

| Full DSpark conversion                               |  Median |
| ---------------------------------------------------- | ------: |
| Previous single-pass JavaScript                      | 64.1 ms |
| JavaScript with four explicit 32-bit reads per block | 51.0 ms |
| Wasm SIMD, copying the output back to JavaScript     | 37.2 ms |
| Wasm SIMD, keeping the output in Wasm memory         | 32.0 ms |

These are seven timed runs per variant in rotating order after one warm-up,
in headless Chrome on an Apple M4. The GGUF was already in memory and the
Wasm module was compiled. Timings include output allocation and conversion,
excluding download, GPU upload and session creation. All 186,002,496 output
bytes matched the previous implementation.

Kipinä keeps the JavaScript converter. A second Wasm module would save about
19 ms **once per load** in the best case here. The faster variant would also
need testing with ONNX Runtime consuming that buffer. It would have no effect
on generation speed.

For each nine-position draft, scanning the score rows directly in JavaScript
reduced the median time to select a chain from 5.13 to 0.24 microseconds
on synthetic scores. GPU inference takes milliseconds per step, so optimizing
this loop further is unlikely to change throughput measurably.

### The graph, built by hand

`make_dspark()` in `make-graphs.py` writes the drafter's graph, one calculation
after another. It has 278. The table with all tokens is not in the drafter's
file. Both graphs take the same three WebGPU buffers as inputs for the token
table, its scales and its zero points. The graph generator writes the offsets in
`graphs/vocabulary.json`. The loader copies those ranges directly from LFM3's
weights into mapped buffers once.

Previously, each session uploaded the 152 MB table and another 131 MB copy
of its codes for the output layer. ONNX Runtime had turned a reshape of
constant data into a second tensor. With the table as an input, that reshape
shares the buffer. This saves 131 MB of uploads for LFM3 alone and 414 MB
with DSpark.

### A shortlist instead of nine rounds

The original goes through the nine places one after another: take the best token,
add how well each of the 128,000 tokens goes after it, take the best again. That is
nine more rounds of calculation, each waiting for the one before.

So it is done differently here:

1. The graph takes the 32 best tokens for each place, without looking at the
   neighbours.
2. It scores all 32 × 32 pairs between each place and the one before, all places at
   the same time.
3. JavaScript gets those small tables and follows the best token after the best
   token ([guesses.js](../src/guesses.js)). That takes next to no time.

A token outside the shortlist can't be chosen, even if it would go very well after
its neighbour. That costs a guess now and then, but never a wrong word: LFM3 checks
them all.

To find the 32 best, tokens are put into 400 groups by their number modulo 400, and
only the best of each group takes part. The most common tokens have low numbers,
and this way they are all in different groups.

Here too, 64-bit numbers sent work back to the processor, five times for each
guess. `TopK` finds the best groups but returns their places in 64 bits. Now each
place is hidden inside its score, as the last 9 bits, and comes out again
afterwards. All results come back as one table. A guess takes 11.0 ms instead of
12.3.

## One step with the drafter

In automatic mode, `#step` in [model.js](../src/model.js) works as follows.

1. **Guess.** The drafter gets LFM3's thoughts about the tokens accepted since the
   last time, and returns nine guesses and how sure it is.
2. **Choose.** [pace.js](../src/pace.js) decides how many of them to check:
   none, or 3 to 9.
3. **Read.** LFM3 reads the last token and those guesses in one go.
4. **Compare.** Guesses are kept up to the first one that LFM3 would not have
   written. Its own token comes after them.
5. **Go back** to behind the last right token.

For controlled comparisons, set [`draftLength`](api.md#lfmchatmessages-options)
to an integer from 2 to 9. This changes the input shape of the DSpark graph.
At length 3, for instance, the drafter receives one token and two blanks.
It computes three shortlists, and LFM3 reads the original token plus up to
three predictions. Verification always respects the remaining output budget.
Fixed runs bypass the adaptive pauses and leave the scheduler's estimates
untouched. Even a fixed length of 9 can differ from automatic mode.

### Undoing a wrong guess

By then LFM3 has read tokens that will not be in the text, and has to forget them.

**Attention** is easy. Its memory is a fixed buffer with a place for each token.
The next token is written over the wrong one, and LFM3 is told how long the text
is, so it doesn't look further.

**Convolutions** are not. They remember only the last 6 inputs, and after five
guesses those are nearly all guesses. What was there before is gone. Most models
have no such layers, so the usual ways to do this leave the problem out.

So `verify.onnx` returns not just the last 6 inputs but the 6 from before with all
new ones after them. If 2 of 5 guesses were right, the next step takes the 6 that
end there:

```text
before        this read               the next step takes
1 2 3 4 5 6 | T  g1 g2 g3 g4 g5       4 5 6 T g1 g2
                    ↑ right up to here
```

It costs two small calculations for each convolution, and nothing has to be read
again.

**The drafter** only ever gets the thoughts about accepted tokens, so it has
nothing to forget.

## Making short reads fast

With all this in place, the drafter made everything _slower_. Checking three
guesses took four times as long as writing one token, though the weights are the
same.

The reason was in ONNX Runtime's shader for `MatMulNBits`. It calculates in tiles
of 32 rows, one row for each token. That is good for long texts. With 4 tokens, 28
of the 32 rows are calculated and thrown away. For a single token it has another
shader, but none for a few.

[short-reads.js](../src/short-reads.js) adds that. While ONNX Runtime
creates its shaders, this puts faster ways into the text of this one:

- **Smaller tiles**, of 4, 6, 8, 10 or 16 rows. The numbers must be constants: with
  a variable the compiler can't unroll the loops, and it becomes four times
  slower.
- **Passing numbers directly**, for 4 to 10 rows on chips that run 32 threads
  together, such as Apple's. Usually the threads of a tile share their input
  through common memory, and all 128 have to wait for each other twice per step.
  Here each thread holds a few numbers and hands them to the others.

|                     | As in ONNX Runtime | With short reads |
| ------------------- | -----------------: | ---------------: |
| LFM3 reads 1 token  |              15 ms |            15 ms |
| LFM3 reads 4 tokens |              66 ms |            22 ms |
| LFM3 reads 6 tokens |              67 ms |            26 ms |
| LFM3 reads 9 tokens |              68 ms |            31 ms |
| The drafter's guess |              21 ms |            11 ms |

Without this, a step with three guesses takes 87 ms. In that time LFM3 writes
nearly 6 tokens on its own, more than such a step can give. With it, a step takes
33 ms, and pays off from about 2 tokens on.

Because this depends on the text of the shader, `package.json` asks for one exact
version of `onnxruntime-web`. A shader that looks different is left as it is: then
it is slower, but still right.

## Deciding when to guess

Guesses are often right in code, tables and sums, and often wrong in stories.
Nobody can tell beforehand, so [pace.js](../src/pace.js) measures while
writing:

- how long a guess takes, and how long reading 1, 4, 5 … 10 tokens takes on this
  device,
- how sure the drafter is of each guess, and so of all guesses up to it.

From these it works out how many guesses should give the most tokens a second.
Every six steps with guesses it looks at what they really gave. If that was more
than 10% slower than LFM3 alone, the drafter rests for 16 tokens, then 32, then
64, and tries again after each rest.

The [current demo benchmark](../README.md#benchmark) uses three fixed prompts
and two output limits. The earlier measurements below used a different set of
prompts. The results depend on how often the guesses match, even within a
single category. Repetitive lists of IDs are easier to predict than weather
readings with varying temperatures and timestamps.

### Earlier measurements

Tokens a second on an M4 with 16 GB, in Chrome, without thinking first. A token
is a word or a part of one.

| Text                           | LFM3 alone | With the drafter | Ratio |
| ------------------------------ | ---------: | ---------------: | ----: |
| Text into JSON                 |         70 |              202 | 2.9 × |
| A sum, step by step            |         63 |              124 | 2.0 × |
| Two-sentence summary           |         66 |              115 | 1.7 × |
| The months as a table          |         70 |               90 | 1.3 × |
| JavaScript with an explanation |         70 |               87 | 1.2 × |
| A polite email                 |         70 |               78 | 1.1 × |
| A story                        |         66 |               68 | 1.0 × |
| A packing list                 |         68 |               65 | 1.0 × |
| A translated sentence          |         67 |               55 | 0.8 × |

Over fourteen different texts it is 1.2 times as fast on average. It helps a lot
where the next words are easy to guess, and makes other texts up to a fifth
slower. These were one or two runs per prompt. Speeds varied by about 10 tokens per second across runs.

## Starting sooner

Before the first word, LFM3 has to read. That takes about 1.3 ms for each token.

**The instructions are read ahead.** This is for an app such as
[Apurini](https://apurini.vercel.app), where each chat begins with about 400 tokens
of instructions: how to answer, what it can't do, the date and time. Reading them
took half a second, for every new chat. Now `prepare` reads them while nobody waits, and
`#keep` remembers that place. A new chat goes on from there:

- Attention's fixed buffers still hold the instructions at the beginning. Only
  what comes after them is written over.
- The small memory of the convolutions and the drafter is kept aside.

This only works if the instructions are exactly the same, and the time in them
changes every minute. So Apurini has them read when it is opened, and again when someone
starts to type, if they are more than a minute old. Typing a question takes longer
than that.

I first moved the time out of its instructions, so that they would stay the same
all day. It was as fast, but LFM3 then got dates wrong: 10 days after 22 December was
suddenly 26 December. A small model depends on such details, so the wording stayed
as it was, and only the moment of reading changed.

When LFM3 is asked to think first, there is a second such place: the end of the
question. The next question comes without the thoughts, so LFM3 goes on from
there, and doesn't read the whole chat again.

**Loading** means bringing 1.3 GB from the browser's storage to the
graphics chip. The pieces are now read six at a time, and the drafter's table of
angles is made for the 4,352 positions it can need, not for 32,768.

|                                | Before |   Now |
| ------------------------------ | -----: | ----: |
| First word in a new chat       |  0.6 s | 0.1 s |
| From opening to being prepared |  3.4 s | 2.9 s |

A later change shortened warm-up. Two tokens exercise prompt reading and
single-token decoding. With DSpark the engine allows six, so it can also
run a draft and verify several guesses. The table below includes the shared
vocabulary and the faster DSpark conversion described above.

| Engine setup through the first token | Before |  After |
| ------------------------------------ | -----: | -----: |
| LFM3 alone                           | 665 ms | 308 ms |
| With DSpark                          | 794 ms | 426 ms |

These are medians of three repeat loads on an M4 in headless Chrome 159 after
one initial run. Timing starts at `Model.load`, with files and tokenizer already
in memory, and ends at the first token of a short JavaScript prompt. Both
versions used the same warm browser runtime. This excludes downloads and cache
reads. The first token after setup still took about 88 ms.

## Is it still LFM3?

Every token is LFM3's own choice, with or without the drafter. The text can still
differ now and then. Reading one token uses another shader than reading several,
and they round differently in the last digits. When two tokens are nearly equally
likely, that decides.

How it was checked:

- **Against the original.** After a text of 3,000 tokens, both ways write the same
  as the original model on the processor, up to a place where the two best tokens
  are only 0.06 apart in score.
- **With and without the drafter**, on fourteen texts: six of them are the same to
  the end, the others go another way at some point. In the nine places I looked at,
  the two tokens were at most 0.15 apart.
- **From kept instructions and read afresh.** Alone, LFM3 writes exactly the same.
  With the drafter, the same question can get slightly different words each time,
  because it doesn't always check the same number of guesses. I looked up
  all these places in the original model: the two tokens were 0.14 to 0.36 apart,
  where the usual distance is 2 to 6. An answer without such a place was the same
  every time.

## What didn't help, and what is left

Tried in December 2026, with no gain that stood out from the usual ups and downs:

- **Other settings of ONNX Runtime:** no checks by WebGPU (`validationMode`), and
  packages of 64 calculations instead of 16. Packages of 4 were slower.
- **Another build of ONNX Runtime** (JSPI). It is 11 MB smaller, but hardly faster,
  and it needs a newer part of WebAssembly that some browsers may not have.
- **Starting the next token before the last has arrived.** ONNX Runtime waits for
  the graphics chip inside each run, so there was nothing to gain.

Still possible:

- **LFM3 and the drafter in one graph.** This would save one more round trip for
  each step. The two graphs already share the vocabulary buffers.
- **DFlash2**, Liquid's larger drafter. Liquid offers DSpark for devices with less
  compute, "such as Apple M4 chips", so it may only pay off on faster ones.

## Changing it

| File                                            | What it does                                      |
| ----------------------------------------------- | ------------------------------------------------- |
| [lfm3.js](../src/lfm3.js)                       | What the package offers: loading, chatting        |
| [store.js](../src/store.js)                     | Downloads files, checks them and keeps them       |
| [make-graphs.py](../scripts/make-graphs.py)     | Makes the three graphs                            |
| [model.js](../src/model.js)                     | Reads, writes, guesses, goes back                 |
| [drafter-weights.js](../src/drafter-weights.js) | Turns GGUF weights into ONNX Runtime's order      |
| [guesses.js](../src/guesses.js)                 | Picks the chain of guesses                        |
| [pace.js](../src/pace.js)                       | Decides when to guess, and how far                |
| [short-reads.js](../src/short-reads.js)         | Makes reading a few tokens fast                   |
| [conversation.js](../src/conversation.js)       | Writes a chat the way LFM3 was trained to read it |
| [answer.js](../src/answer.js)                   | Ends thoughts that go on for too long             |

After a change to the graphs, run these two. The second one renews the checksums
of the files that are downloaded:

```bash
npm run graphs
```

```bash
npm run catalog
```

**Watch out for calculations that go back to the processor.** ONNX Runtime does
that without an error, for example with 64-bit numbers or with `GatherElements` on
whole numbers. To find them, count the calls of `GPUBuffer.prototype.mapAsync`
during one read: there should be exactly one.

For a new version of `onnxruntime-web`, compare the times for 1 and 4 tokens. If 4
take more than twice as long as 1, `short-reads.js` no longer fits the shader.
