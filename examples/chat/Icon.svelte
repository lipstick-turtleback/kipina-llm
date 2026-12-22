<script>
  let { name, size = 17 } = $props();
  const paths = {
    chat: "M5 18a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-6 4z",
    speed: "M4 20v-6m8 6V4m8 16V9",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
    arrow: "M12 20V4m-7 7 7-7 7 7",
    play: "M6 4v16l14-8z",
    stop: "M5 5h14v14H5z",
    new: "M4 12h16M12 4v16",
    power: "M12 2v10M6 5a9 9 0 1 0 12 0",
    swap: "M3 7h17l-4-4M21 17H4l4 4",
    sun: "M8 16a4 4 0 1 1 8 0M3 16h18M6 20h12M12 4v3M4 8l2 2m14-2-2 2",
    pen: "m4 15 11-11a3.54 3.54 0 0 1 5 5L9 20l-6 1zM14 5l5 5",
    code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18",
    more: "m9 6 6 6-6 6",
    copy: "M9 9h12v12H9zM15 5V3H3v12h2",
    tick: "m4 12 5 5L20 6",
    external: "M6 18 18 6M7 6h11v11",
  };
</script>

<svg
  aria-hidden="true"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={name === "stop" ? "currentColor" : "none"}
  stroke="currentColor"
  stroke-width={name === "speed" ? 2.6 : 1.75}
  stroke-linecap="round"
  stroke-linejoin="round"
>
  <path d={paths[name]} />
</svg>
