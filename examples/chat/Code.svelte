<script>
  import { onDestroy } from "svelte";

  import { highlight } from "./highlight.js";

  let { language, text } = $props();
  let label = $state("Copy");
  let timer;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      label = "Copied";
    } catch {
      label = "Select text to copy";
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      label = "Copy";
    }, 2000);
  }
  onDestroy(() => clearTimeout(timer));
</script>

<div class="code">
  <div class="row">
    <span>{language || "Code"}</span>
    <button type="button" class="link" onclick={copy} aria-live="polite">
      {label}
    </button>
  </div>
  <pre><code
      >{#each highlight(text, language) as part}{#if part.kind}<span
            class={part.kind}>{part.text}</span
          >{:else}{part.text}{/if}{/each}</code
    ></pre>
</div>

<style>
  .code {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--paper);
    overflow: hidden;
    margin: 0.6em 0;
  }
  .code:first-child {
    margin-top: 0;
  }
  .row {
    font-size: 13px;
    color: var(--muted);
    background: var(--wash);
    padding: 7px 14px;
    gap: 12px;
  }
  .row span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  pre {
    margin: 0;
    padding: 14px;
    overflow: auto;
    line-height: 1.5;
    font-size: 14px;
  }
  .keyword {
    color: light-dark(#973c84, #eda5d2);
  }
  .key {
    color: light-dark(#225ca5, #9fc8ff);
  }
  .string {
    color: light-dark(#187257, #82d9af);
  }
  .value {
    color: light-dark(#b14415, #ffa979);
  }
  .comment {
    color: var(--muted);
    font-style: italic;
  }
</style>
