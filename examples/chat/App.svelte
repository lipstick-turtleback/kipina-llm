<script>
  import { filesFor, kept, namesIn, openStore } from "kipina-llm/files";
  import { findProblem } from "kipina-llm/support";
  import { onMount, tick } from "svelte";
  import { limit, prompts } from "./bench.js";
  import Markdown from "./Markdown.svelte";
  import spark from "./spark.svg";

  const problems = {
    insecure: "Open this demo over HTTPS or on localhost.",
    "no-webgpu": "Open this demo in a browser with WebGPU enabled.",
    "no-graphics":
      "No GPU available. Check hardware acceleration in your browser.",
    "no-16-bit": "This GPU does not support 16-bit shaders.",
    "too-small": "This GPU cannot hold the model’s largest buffer.",
  };
  const ideas = [
    "Explain why sunsets are red",
    "Write a haiku about snow",
    "List five cities as JSON",
  ];
  let worker, end;
  let input = $state();
  let page = $state("Chat");
  let phase = $state("checking");
  let failed = $state("");
  let drafter = $state(true);
  let think = $state(false);
  let cached = $state.raw(new Set());
  let progress = $state(0);
  let draft = $state("");
  let turns = $state([]);
  let results = $state({ plain: {}, spark: {} });
  let running = $state("");
  let busy = $derived(["loading", "writing", "testing"].includes(phase));
  let loaded = $derived(["ready", "writing", "testing"].includes(phase));
  let bench = $derived(page === "Benchmark");
  let mode = $derived(drafter ? "spark" : "plain");
  let missing = $derived(
    filesFor({ drafter }).reduce((n, f) => n + f.size - kept(cached, f), 0),
  );
  const size = (n) =>
    n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${Math.ceil(n / 1e6)} MB`;

  async function check() {
    phase = "checking";
    failed = "";
    try {
      const problem = await findProblem();
      if (problem) {
        phase = "unsupported";
        failed = problems[problem];
        return;
      }
      cached = await namesIn(await openStore());
      phase = "idle";
    } catch {
      phase = "unsupported";
      failed = "Could not open browser storage. Allow site data and try again.";
    }
  }

  onMount(() => {
    check();
    return () => worker?.terminate();
  });

  async function scroll(force = false) {
    const nearBottom =
      document.documentElement.scrollHeight -
        window.scrollY -
        window.innerHeight <
      140;
    await tick();
    if (force || nearBottom) end?.scrollIntoView({ block: "end" });
  }

  function clear() {
    turns = [];
    draft = "";
    failed = "";
    worker?.postMessage({ type: "reset" });
    input?.focus();
  }

  async function unload(message = "") {
    worker?.terminate();
    worker = undefined;
    running = "";
    await check();
    if (message) failed = message;
  }

  function load() {
    if (phase !== "idle") return;
    phase = "loading";
    progress = 0;
    failed = "";
    worker = new Worker(new URL("./worker.js", import.meta.url), {
      type: "module",
    });
    worker.onerror = () => {
      if (phase === "writing") draft = turns.pop().question;
      unload("The worker stopped. Reload the model to try again.");
    };
    worker.onmessage = ({ data }) => receive(data);
    const history = turns
      .filter((turn) => turn.content)
      .flatMap((turn) => [
        { role: "user", content: turn.question },
        { role: "assistant", content: turn.content },
      ]);
    worker.postMessage({ type: "load", drafter, history });
  }

  async function receive(data) {
    const turn = turns.at(-1);
    switch (data.type) {
      case "progress":
        progress = data.loaded / data.total;
        break;
      case "ready":
        phase = "ready";
        if (bench) run();
        else {
          await tick();
          input?.focus();
        }
        break;
      case "text":
      case "done":
        Object.assign(turn, data);
        if (data.type === "done") {
          phase = "ready";
          await tick();
          input?.focus();
        }
        scroll();
        break;
      case "running":
        running = data.label;
        break;
      case "result":
        results[mode][data.label] = data.stats;
        break;
      case "error":
        if (phase === "loading")
          return unload(data.aborted ? "" : data.message);
        if (phase === "writing") draft = turns.pop().question;
        failed = data.aborted ? "" : data.message;
        phase = "ready";
        running = "";
        break;
      case "finished":
        running = "";
        phase = "ready";
        break;
    }
  }

  function send() {
    const content = draft.trim();
    if (!content || phase !== "ready") return;
    failed = "";
    turns.push({ question: content, content: "", thought: "", type: "text" });
    phase = "writing";
    draft = "";
    worker.postMessage({ type: "chat", content, think });
    scroll(true);
  }

  function run() {
    if (phase !== "ready") return;
    phase = "testing";
    results[mode] = {};
    failed = "";
    worker.postMessage({ type: "bench" });
  }
  function stop() {
    if (phase === "loading") return unload();
    worker?.postMessage({ type: "stop" });
  }
</script>

<header>
  <div class="bar">
    <strong class="brand">
      <img src={spark} alt="" width="29" height="29" />Kipinä
    </strong>
    <nav aria-label="Demo">
      {#each ["Chat", "Benchmark"] as tab}
        <button
          type="button"
          class={{ active: page === tab }}
          aria-current={page === tab ? "page" : undefined}
          disabled={busy}
          onclick={() => {
            page = tab;
            if (loaded) failed = "";
          }}
        >
          {tab}
        </button>
      {/each}
    </nav>
    <a
      class="source"
      href="https://github.com/lipstick-turtleback/kipina-llm"
      aria-label="Source on GitHub"
    >
      GitHub <span aria-hidden="true">↗</span>
    </a>
  </div>
</header>

<main class={{ chatting: loaded && !bench }}>
  {#if !loaded}
    <section class="intro">
      <div>
        <p class="eyebrow">Liquid AI / WebGPU</p>
        <h1>{bench ? "Benchmark" : "LFM3 1.7B"}</h1>
        <p>
          {bench
            ? "Compare generation speed with and without the DSpark drafter."
            : "Run a language model in your browser. Your messages stay on this device."}
        </p>
      </div>
      <svg class="wave" viewBox="0 0 240 152" aria-hidden="true">
        {#each Array(36) as _, x}
          {#each Array(23) as _, y}
            {const mid = 11 + 4 * Math.sin(x / 5) - 2 * Math.cos(x / 3)}
            {const height = 2 + 7 * Math.sin(((x + 1) * Math.PI) / 37) ** 2}
            {const power = Math.max(0, 1 - Math.abs(mid - y) / height)}
            <circle
              cx={x * 6.6 + 4}
              cy={y * 6.6 + 3}
              r={0.75 + power * 2.15}
              opacity={0.17 + power * 0.83}
            />
          {/each}
        {/each}
      </svg>
    </section>
    <section class="setup panel">
      <div class="row">
        <h2>Engine setup</h2>
        {#if phase !== "unsupported"}
          <span class={["status", { checking: phase === "checking" }]}>
            {phase === "checking" ? "Checking GPU" : "WebGPU ready"}
          </span>
        {/if}
      </div>
      <label class="row setting">
        <span>
          <b>DSpark drafter</b><small>
            Predict several tokens at once. Best for structured text.
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-checked={drafter}
          bind:checked={drafter}
          disabled={phase !== "idle"}
        />
      </label>
      {#if phase === "loading"}
        <div class="row" role="status">
          <b>
            {progress >= 1
              ? "Starting engine…"
              : `Downloading · ${Math.floor(progress * 100)}%`}
          </b><button type="button" class="link" onclick={stop}>Cancel</button>
        </div>
        <progress value={progress} max="1" aria-label="Model download"
        ></progress>
      {:else if phase === "unsupported"}
        <button type="button" class="primary" onclick={check}>
          Check again
        </button>
      {:else}
        <button
          type="button"
          class="primary"
          disabled={phase !== "idle"}
          onclick={load}
        >
          {phase === "checking"
            ? "Checking browser…"
            : (missing ? "Download" : "Load") +
              (bench ? " and run benchmark" : " model")}
          {#if phase === "idle" && missing}<span>{size(missing)}</span>{/if}
        </button>
        <small class="note">
          {phase === "checking"
            ? "Checking saved files…"
            : missing
              ? "Model files are saved in this browser for next time."
              : "All model files are saved locally."}
        </small>
      {/if}
    </section>
  {:else}
    <div class="row engine">
      <span class="status">
        LFM3 1.7B · {drafter ? "DSpark on" : "DSpark off"}
      </span>
      <div>
        {#if !bench && turns.length}<button
            type="button"
            class="link"
            disabled={busy}
            onclick={clear}
          >
            New chat
          </button>{/if}
        <button
          type="button"
          class="link"
          disabled={busy}
          onclick={() => {
            if (bench) drafter = !drafter;
            unload();
          }}
        >
          {bench ? "Change mode" : "Unload"}
        </button>
      </div>
    </div>
  {/if}

  {#if failed}<p class="error" role="alert">{failed}</p>{/if}

  {#if bench}
    <section class="bench">
      <h2>{loaded ? "Benchmark" : "Test prompts"}</h2>
      <p>
        Three prompts, up to {limit} tokens each. Expand a row to see the prompt.
      </p>
      <div class="panel table">
        <div class="grid headings">
          <span>Prompt</span><span>LFM3 alone</span><span>+ DSpark</span>
        </div>
        {#each prompts as [label, prompt]}
          <details>
            <summary class="grid">
              <span class="task">
                <b>{label}</b>
                {#if results.plain[label]?.speed && results.spark[label]?.speed}
                  <small>
                    {(
                      results.spark[label].speed / results.plain[label].speed
                    ).toFixed(2)}× with DSpark
                  </small>
                {/if}
              </span>
              {#each ["plain", "spark"] as key}
                {const stats = $derived(results[key][label])}
                <span>
                  {#if running === label && mode === key}Running…
                  {:else if stats}
                    <b>{stats.speed ?? "—"} tok/s</b><small>
                      {stats.first} ms · {stats.tokens}&nbsp;tokens
                    </small>
                  {:else}—{/if}
                </span>
              {/each}
            </summary>
            <p>{prompt}</p>
          </details>
        {/each}
      </div>
      <small>
        Speed excludes the first token. Times show how long that token took.
        Results vary with GPU load and output text.
      </small>
      {#if loaded}
        <button type="button" class="primary" onclick={busy ? stop : run}>
          {busy ? "Stop benchmark" : "Run benchmark"}
        </button>
        <small class="note">
          Change mode to compare. Results stay here until you refresh.
        </small>
      {/if}
    </section>
  {:else if loaded}
    {#if !turns.length}
      <section class="empty">
        <img src={spark} alt="" width="44" height="44" />
        <h1>What would you like to try?</h1>
        <div class="ideas">
          {#each ideas as idea}
            <button
              type="button"
              onclick={() => {
                draft = idea;
                input.focus();
              }}
            >
              {idea}
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <section class="history" aria-label="Conversation">
        {#each turns as turn}
          <p class="question">{turn.question}</p>
          <div class="answer">
            <img src={spark} width="22" height="22" alt="Kipinä" />
            <div>
              {#if turn.thought}<details>
                  <summary>Thoughts</summary>
                  <p>{turn.thought}</p>
                </details>{/if}
              {#if turn.content}
                <Markdown text={turn.content} />
              {:else}
                <p>
                  {turn.stopped
                    ? "Stopped"
                    : turn.type === "done"
                      ? "No text returned."
                      : "Thinking…"}
                </p>
              {/if}
              {#if turn.stats}
                <small>
                  {turn.stopped ? "Stopped · " : ""}{turn.stats.tokens} tokens · {turn
                    .stats.first} ms to first token{turn.stats.speed
                    ? ` · ${turn.stats.speed} tok/s`
                    : ""}
                </small>
              {/if}
            </div>
          </div>
        {/each}
      </section>
    {/if}
    <form
      class="panel"
      onsubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <textarea
        rows="2"
        bind:this={input}
        bind:value={draft}
        aria-label="Message"
        placeholder="Message LFM3…"
        onkeydown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            send();
          }
        }}></textarea>
      <div class="row">
        <label class="think">
          <input
            type="checkbox"
            role="switch"
            aria-checked={think}
            bind:checked={think}
            disabled={busy}
          /> Think first
        </label>
        {#if busy}
          <button type="button" class="send" onclick={stop}>Stop ■</button>
        {:else}
          <button type="submit" class="send" disabled={!draft.trim()}>
            Send ↑
          </button>
        {/if}
      </div>
    </form>
  {/if}
  <footer>
    <a
      href="https://github.com/lipstick-turtleback/kipina-llm/blob/main/docs/how-it-works.md"
    >
      How it works ↗
    </a>
    <a href="/lfm-open-license.txt">LFM Open License ↗</a>
  </footer>
  <div bind:this={end}></div>
</main>
