<script>
  import { limit, prompts } from "./bench.js";
  import Icon from "./Icon.svelte";

  let { loaded, running, results, mode, busy, run, stop } = $props();
  const speed = (stats) => stats?.speed ?? 0;
  let peak = $derived(
    Math.max(
      1,
      ...Object.values(results.plain).map(speed),
      ...Object.values(results.spark).map(speed),
    ),
  );
</script>

<section class="bench">
  <h2>{loaded ? "Benchmark" : "Test prompts"}</h2>
  <p>
    Three prompts, up to {limit} tokens each. Select a row to read the prompt.
  </p>
  <div class="panel table">
    <div class="grid headings">
      <span>Prompt</span><span>LFM3 alone</span><span>+ DSpark</span>
    </div>
    {#each prompts as [label, prompt]}
      {const plain = $derived(speed(results.plain[label]))}
      {const spark = $derived(speed(results.spark[label]))}
      <details>
        <summary class="grid">
          <span class="task">
            <b><Icon name="more" size={14} />{label}</b>
            {#if plain && spark}
              <small>
                {(spark / plain).toFixed(2)}× <span>with DSpark</span>
              </small>
            {/if}
          </span>
          {#each ["plain", "spark"] as key}
            {const stats = $derived(results[key][label])}
            <span class="reading">
              {#if running === label && mode === key}
                <span class="running" role="status">Running…</span>
              {:else if stats}
                <b>{stats.speed ?? "—"} <span>tok/s</span></b>
                <span class={["meter", key]} aria-hidden="true">
                  <i style:width={`${(100 * speed(stats)) / peak}%`}></i>
                </span>
                <small>
                  {stats.first} ms <span>· {stats.tokens} tokens</span>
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
    Time to first token in ms. Speed in tokens per second after the first token.
  </small>
  {#if loaded}
    <button type="button" class="primary" onclick={busy ? stop : run}>
      <Icon name={busy ? "stop" : "play"} />{busy
        ? "Stop benchmark"
        : "Run benchmark"}
    </button>
    <small class="note">
      Change mode to compare. Results stay here until you refresh.
    </small>
  {/if}
</section>

<style>
  .bench {
    margin-top: 36px;
  }
  h2 {
    font-size: clamp(24px, 4vw, 32px);
    letter-spacing: -0.04em;
  }
  p {
    font-size: 15px;
    color: var(--muted);
    margin: 4px 0 22px;
  }
  .table {
    padding: 0 24px;
    margin-bottom: 12px;
  }
  .grid {
    display: grid;
    grid-template-columns: 1.25fr 1fr 1fr;
    align-items: center;
    gap: 6%;
    padding: 20px 0;
    font-size: 15px;
  }
  .grid > span:where(:not(:first-child)) {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .headings {
    font-size: 12px;
    letter-spacing: 0.045em;
    font-weight: 550;
    text-transform: uppercase;
    color: var(--muted);
    padding-bottom: 15px;
  }
  details {
    border-top: 1px solid var(--line);
  }
  summary {
    cursor: pointer;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  .task b {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .task :global(svg) {
    color: var(--muted);
    transition: transform 0.18s ease;
  }
  summary:hover :global(svg) {
    color: var(--accent);
  }
  details[open] :global(svg) {
    transform: rotate(90deg);
  }
  .grid small {
    font-size: 12px;
  }
  .task small {
    margin-left: 21px;
  }
  .reading b {
    font-size: 17px;
  }
  .reading b span {
    font-size: 13px;
    font-weight: 450;
  }
  .meter {
    display: block;
    height: 4px;
    background: var(--wash);
    border-radius: 8px;
    overflow: hidden;
    margin: 6px 0;
  }
  .meter i {
    display: block;
    height: 100%;
    border-radius: 8px;
    background: var(--ink);
  }
  .spark i {
    background: var(--accent);
  }
  .running {
    font-size: 14px;
    color: var(--muted);
  }
  .primary {
    margin-top: 24px;
  }
  @media (max-width: 600px) {
    .table {
      padding: 0 14px;
    }
    .grid {
      font-size: 13px;
      gap: 12px;
      grid-template-columns: 1.2fr 1fr 1fr;
      padding: 16px 0;
    }
    .headings {
      font-size: 10px;
      letter-spacing: 0;
    }
    .task b {
      gap: 2px;
    }
    .task small {
      margin-left: 16px;
    }
    .grid small span {
      display: none;
    }
    .reading b {
      font-size: 14px;
    }
    .reading b span {
      font-size: 11px;
    }
    .running {
      font-size: 12px;
    }
  }
</style>
