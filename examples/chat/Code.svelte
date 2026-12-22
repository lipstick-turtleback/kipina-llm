<script>
  import Copy from "./Copy.svelte";
  import { highlight } from "./highlight.js";

  let { language, text } = $props();
</script>

<div class="code">
  <div class="row">
    <span>{language || "Code"}</span>
    <Copy {text} />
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
    padding: 4px 14px;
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
