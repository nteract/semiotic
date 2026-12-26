<script>
  import { chartAction } from "@semiotic-experiment/dom-adapters/svelte"
  let { draw, options } = $props()
  const chart = chartAction(draw)
</script>

<div use:chart={options}></div>
