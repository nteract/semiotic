<script>
  import { chartAction } from "@semiotic-experiment/dom-adapters/svelte"
  import { mountSankey, mountStackedBar } from "@semiotic-experiment/chart-feeds/framework"
  import { shipments } from "./shipments.mts"

  const flow = chartAction(mountSankey)
  const bars = chartAction(mountStackedBar)
  let corrected = $state(false)
  let status = $state("open")
  const view = $derived(shipments(corrected))
  const failed = () => { status = "failed" }
</script>

<main>
  <header>
    <p>Branch deliveries · Books</p>
    <h1>Where did the books go?</h1>
    <p>Which branch received more? Compare the two versions and trace the change back to a supplier.</p>
    <button onclick={() => corrected = !corrected}>{corrected ? "Undo correction" : "Apply correction"}</button>
    <output>{corrected ? "Corrected" : "Original"}</output>
    <button onclick={() => status = status === "open" ? "closed" : "open"}>
      {status === "open" ? "Close views" : status === "closed" ? "Open views" : "Retry views"}
    </button>
    {#if status === "failed"}<p role="alert">Charts unavailable. Retry to load both views.</p>{/if}
  </header>
  {#if status === "open"}
    <section>
      <h2>Routes</h2>
      <ul aria-label="Route key">
        {#each view.key as node (node.id)}
          <li style:border-color={node.color}>{node.id}</li>
        {/each}
      </ul>
      <div data-semiotic-chart="sankey" use:flow={{ request: view.flow, onChartError: failed }}></div>
    </section>
    <section>
      <h2>Books by branch</h2>
      <div data-semiotic-chart="stacked-bar" use:bars={{ request: view.bars, onChartError: failed }}></div>
    </section>
  {/if}
</main>
