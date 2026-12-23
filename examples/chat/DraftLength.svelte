<script>
  import { drafts } from "./bench.js";

  let { selected = $bindable(), busy } = $props();
</script>

<label
  title="Auto adapts verification and pauses. A number fixes the draft length."
>
  DSpark
  <select
    bind:value={selected}
    disabled={busy}
    aria-label="DSpark draft length"
  >
    {#each drafts as value}
      <option {value}>{value}</option>
    {/each}
  </select>
</label>

<style>
  label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    text-transform: none;
    letter-spacing: normal;
  }
  select {
    font: inherit;
    color: var(--ink);
    background: var(--wash);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 4px 3px;
    cursor: pointer;
  }
  select:disabled {
    cursor: default;
  }
</style>
