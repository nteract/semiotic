const loaders = {
  javascript: () => import("./javascript.js"),
  react: () => import("./react.js"),
  vue: () => import("../../../../experiments/semiotic-4/target/docs-assets/vue.js"),
  angular: () => import("../../../../experiments/semiotic-4/target/docs-assets/angular.js"),
  svelte: () => import("../../../../experiments/semiotic-4/target/docs-assets/svelte.js"),
  elements: () => import("./elements.js")
}

// Give each framework an exclusive subtree. Cancelling a slow import or
// detaching while WASM loads must never publish a handle into the next tab.
export function mountViews(runtime, views, ready, failed) {
  let active = true
  const cleanup = []
  function stop() {
    active = false
    for (const release of cleanup.splice(0).reverse()) release()
  }
  function fail(error) {
    if (!active) return
    stop()
    failed(error)
  }
  async function start() {
    const module = await loaders[runtime]()
    if (!active) return
    const host = module.open ? await module.open() : module
    if (!active) return host.dispose?.()
    if (host.dispose) cleanup.push(host.dispose)
    const entries = await Promise.all(views.map(({ element, spec, request }) => new Promise((resolve, reject) => {
      const node = element.ownerDocument.createElement("div")
      element.append(node)
      cleanup.push(() => node.remove())
      cleanup.push(host.attach(node, spec, {
        request,
        onChartChange: chart => { if (chart) resolve([spec.kind, chart]) },
        onChartError: reject
      }))
    })))
    if (!active) return
    const dispose = await ready(Object.fromEntries(entries), () => active)
    if (dispose) {
      if (active) cleanup.push(dispose)
      else dispose()
    }
  }
  start().catch(fail)
  return stop
}
