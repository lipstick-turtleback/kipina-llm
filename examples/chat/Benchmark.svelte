<script>
  import { drafts, lengths, prompts } from "./bench.js";
  import DraftLength from "./DraftLength.svelte";
  import Icon from "./Icon.svelte";

  let {
    length = $bindable(),
    selected = $bindable(),
    loaded,
    running,
    results,
    mode,
    busy,
    run,
    stop,
  } = $props();
  const speed = (stats) => stats?.speed ?? 0;
  let peak = $derived(
    Math.max(
      1,
      ...Object.values(results.plain).map(speed),
      ...Object.values(results[selected]).map(speed),
    ),
  );
  let compared = $derived(
    drafts.filter((key) => Object.keys(results[key]).length),
  );
</script>

<section class="bench">
  <div class="row heading">
    <h2>{loaded ? "Benchmark" : "Test prompts"}</h2>
    <fieldset class="length" aria-label="Benchmark length">
      {#each Object.keys(lengths) as key}
        <button
          type="button"
          disabled={busy}
          aria-pressed={length === key}
          onclick={() => (length = key)}
        >
          {key}
        </button>
      {/each}
    </fieldset>
  </div>
  <p>
    Three prompts, up to {lengths[length]} tokens each. Select a row to read the prompt.
  </p>
  <div class="panel table">
    <div class="grid headings">
      <span>Prompt</span><span>LFM3 alone</span>
      <span><DraftLength bind:selected {busy} /></span>
    </div>
    {#each prompts as [label, prompt]}
      {const plain = $derived(speed(results.plain[label]))}
      {const spark = $derived(speed(results[selected][label]))}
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
          {#each ["plain", selected] as key}
            {const stats = $derived(results[key][label])}
            <span class="reading">
              {#if running?.label === label && mode === key}
                <span class="running">
                  {running.tokens} / {lengths[length]}
                </span>
                <progress
                  aria-label={`${label} tokens generated`}
                  value={running.tokens}
                  max={lengths[length]}
                ></progress>
              {:else if stats}
                <b>{stats.speed ?? "—"} <span>tok/s</span></b>
                <span
                  class={["meter", { spark: key !== "plain" }]}
                  aria-hidden="true"
                >
                  <i style:width={`${(100 * speed(stats)) / peak}%`}></i>
                </span>
                <small>
                  {stats.first} ms
                  <span><span>·</span> {stats.tokens} tokens</span>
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
      {mode === "plain"
        ? "Change mode to run DSpark. Results stay here until you refresh."
        : "Choose Auto or a fixed draft length above. Change mode to run LFM3 alone."}
    </small>
  {/if}
  {#if compared.length > 1}
    <table>
      <caption>Draft length comparison · tok/s</caption>
      <thead>
        <tr>
          <th>Draft</th>{#each prompts as [label]}<th>{label}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each compared as key}
          <tr class={{ current: key === selected }}>
            <th scope="row">{key}</th>
            {#each prompts as [label]}
              <td>{results[key][label]?.speed ?? "—"}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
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
  .heading {
    flex-wrap: wrap;
    gap: 8px;
  }
  .length {
    display: flex;
    margin: 0;
    border: 0;
    padding: 3px;
    background: var(--wash);
    border-radius: 20px;
  }
  .length button {
    padding: 5px 12px;
    border-radius: inherit;
    font-size: 13px;
    font-weight: 500;
    color: var(--muted);
  }
  .length button[aria-pressed="true"] {
    background: var(--paper);
    box-shadow: 0 1px 3px #18170715;
    color: var(--ink);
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
    align-items: center;
    font-size: 12px;
    letter-spacing: 0.045em;
    font-weight: 550;
    text-transform: uppercase;
    color: var(--muted);
    padding-bottom: 15px;
  }
  table {
    width: 100%;
    margin-top: 30px;
    border-collapse: collapse;
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  caption {
    text-align: left;
    font-size: 16px;
    font-weight: 550;
    margin-bottom: 8px;
  }
  th,
  td {
    padding: 8px;
    border-bottom: 1px solid var(--line);
  }
  th {
    font-weight: 500;
    color: var(--muted);
  }
  th:first-child {
    text-align: left;
  }
  .current {
    background: var(--wash);
  }
  details {
    border-top: 1px solid var(--line);
  }
  details p {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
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
  progress {
    display: block;
    height: 6px;
    margin-top: 6px;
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
    .reading small > span {
      display: block;
    }
    .reading b {
      font-size: 14px;
    }
    .reading b span {
      font-size: 11px;
    }
    .task small span,
    .reading small span span {
      display: none;
    }
    .running {
      font-size: 12px;
    }
  }
</style>
