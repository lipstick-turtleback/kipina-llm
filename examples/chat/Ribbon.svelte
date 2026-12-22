<svg
  viewBox="0 0 300 180"
  aria-hidden="true"
  fill="none"
  stroke="var(--accent)"
  stroke-linecap="round"
>
  {#each Array(28) as _, i}
    {const t = i / 27}
    <path
      d={`M2 ${89 + 12 * t}
      C ${54 + 15 * t} ${89 + 12 * t} ${60 + 36 * t} ${12 + 124 * t} ${102 + 32 * t} ${12 + 124 * t}
      C ${147 + 28 * t} ${12 + 124 * t} ${145 + 41 * t} ${166 - 126 * t} ${195 + 28 * t} ${166 - 126 * t}
      S 250 ${95 - 12 * t} 298 ${95 - 12 * t}`}
      stroke-width="1.25"
    />
  {/each}
</svg>
