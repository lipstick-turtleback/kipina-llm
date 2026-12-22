<script>
  import { lexer } from "marked";
  import Code from "./Code.svelte";

  let { text } = $props();
  // Only render elements we choose. Model-supplied HTML, links and images
  // stay text, so a response cannot execute scripts or load remote resources.
  let tokens = $derived(lexer(text));
</script>

{#snippet render(items)}
  {#each items as item}
    {#if item.type === "code"}
      <Code language={item.lang?.split(/\s/)[0]} text={item.text} />
    {:else if item.type === "codespan"}
      <code>{item.text}</code>
    {:else if item.type === "paragraph"}
      <p>{@render render(item.tokens)}</p>
    {:else if item.type === "strong"}
      <strong>{@render render(item.tokens)}</strong>
    {:else if item.type === "em"}
      <em>{@render render(item.tokens)}</em>
    {:else if item.type === "heading"}
      <h3>{@render render(item.tokens)}</h3>
    {:else if item.type === "blockquote"}
      <blockquote>{@render render(item.tokens)}</blockquote>
    {:else if item.type === "list"}
      <svelte:element
        this={item.ordered ? "ol" : "ul"}
        start={item.start || undefined}
      >
        {#each item.items as entry}
          <li>{@render render(entry.tokens)}</li>
        {/each}
      </svelte:element>
    {:else if item.type === "table"}
      <div class="scroll">
        <table>
          <thead>
            <tr>
              {#each item.header as cell}<th>
                  {@render render(cell.tokens)}
                </th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each item.rows as row}
              <tr>
                {#each row as cell}<td>{@render render(cell.tokens)}</td>{/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if item.type === "br"}
      <br />
    {:else if item.type === "hr"}
      <hr />
    {:else if item.type === "text" && item.tokens}
      {@render render(item.tokens)}
    {:else if item.type !== "space"}
      {item.type === "text" || item.type === "escape" ? item.text : item.raw}
    {/if}
  {/each}
{/snippet}

<div class="markdown">{@render render(tokens)}</div>

<style>
  .markdown :global(ol),
  .markdown :global(ul) {
    padding-left: 1.6em;
  }
  p {
    white-space: pre-line;
  }
  p + p {
    margin-top: 0.75em;
  }
  h3 {
    font-size: 1.1em;
    margin: 1em 0 0.4em;
  }
  h3:first-child {
    margin-top: 0;
  }
  code {
    background: var(--wash);
    padding: 2px 5px;
    border-radius: 4px;
    font-size: 0.88em;
  }
  blockquote {
    margin: 1em 0;
    border-left: 3px solid var(--accent);
    padding-left: 1em;
  }
  .scroll {
    overflow: auto;
  }
  table {
    border-collapse: collapse;
    font-size: 0.9em;
  }
  th,
  td {
    padding: 0.4em 0.8em;
    border: 1px solid var(--line);
    text-align: left;
  }
</style>
