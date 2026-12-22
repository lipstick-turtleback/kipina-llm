<script>
  import { onDestroy } from "svelte";
  import Icon from "./Icon.svelte";

  let { text, what = "code" } = $props();
  let label = $state("");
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
      label = "";
    }, 2000);
  }
  onDestroy(() => clearTimeout(timer));
</script>

<button
  type="button"
  class="link"
  onclick={copy}
  aria-label={label || `Copy ${what}`}
  title={`Copy ${what}`}
  aria-live="polite"
>
  <Icon name={label === "Copied" ? "tick" : "copy"} size={15} />{label ||
    (what === "code" ? "Copy" : "")}
</button>

<style>
  button.link {
    gap: 5px;
    font-size: 13px;
    min-height: 28px;
    min-width: 28px;
  }
</style>
