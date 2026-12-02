import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Usage: node scripts/check-streaming-host.mjs <scatter-host.tgz>")

await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  await page.evaluate(async () => {
    const BrowserWorker = window.Worker
    window.Worker = class extends BrowserWorker {
      constructor(...args) {
        super(...args)
        this.addEventListener("message", ({ data }) => {
          if (data.type === "ready" && data.projectionModule) workerTraffic.shared++
          if (data.type === "frame" && data.delta?.geometry) workerTraffic.moved++
          if (data.type === "frame" && data.frame) workerTraffic.full++
        })
      }
    }
    window.workerTraffic = { shared: 0, moved: 0, full: 0 }
    window.api = await import("@semiotic-experiment/scatter-host")
    window.runtime = await api.loadScatterRuntime()
    window.base = { version: 2, capacity: 6, idType: "string", plot: { width: 180, height: 130 } }
    window.seed = [{ id: "lo", x: 0, y: 0 }, { id: "hi", x: 10, y: 10 }, { id: "gap", x: null, y: 8 }]
    const empty = api.mountScatter(first, runtime, { ...base, data: [] })
    const omitted = api.mountScatter(second, runtime, base)
    if (empty.committedRevision !== 1 || omitted.committedRevision !== 0) throw Error("Initial data presence")
    empty.dispose()
    omitted.dispose()
  })
  for (const worker of [false, true]) for (const renderer of ["canvas", "svg"]) {
    await page.evaluate(async ({ worker, renderer }) => {
      // The oracle has the same compiled Rust program and public host but requests
      // the complete scene/SVG after each commit. Compare presentation as well as data.
      window.counts = { full: 0, chrome: 0, compact: 0 }
      window.workerTraffic = { shared: 0, moved: 0, full: 0 }
      function instrument(compact) {
        return { createOwner(request) {
          const owner = runtime.createOwner(request)
          const tracked = name => (...args) => {
            if (compact) counts.full++
            return owner[name](...args)
          }
          return { dispatch: owner.dispatch.bind(owner), dispose: owner.dispose.bind(owner),
            scene: tracked("scene"), frame: tracked("frame"), ...(compact && {
              project: owner.project,
              delta(baseRevision) { const patch = owner.delta(baseRevision); if (patch) counts.compact++; return patch },
              chrome() { counts.chrome++; return owner.chrome() }
            }) }
        } }
      }
      const input = { ...base, data: seed }
      window.chart = worker ? api.mountWorkerScatter(first, input, { renderer })
        : api.mountScatter(first, instrument(true), input, { renderer })
      window.oracle = api.mountScatter(second, instrument(false), input, { renderer })
      await chart.ready
      window.unchanged = first.querySelector('tbody tr:nth-child(2)')
      window.plot = first.querySelector('[data-scatter-plot]').firstElementChild
      window.axes = first.querySelector('[data-layer="axes"]')
      window.apply = async (method, value) => {
        const receipt = await chart[method](value)
        const reference = oracle[method](value)
        if (JSON.stringify(receipt) !== JSON.stringify(reference)) throw Error("Receipt mismatch")
        if ("revision" in receipt) await chart.presented?.(receipt.revision)
        if (chart.presentationError) throw chart.presentationError
        return receipt
      }
    }, { worker, renderer })
    const compare = async () => {
      const { actual, expected, table, referenceTable, image, referenceImage } = await page.evaluate(renderer => {
        const image = root => {
          if (renderer === "canvas") return root.querySelector("canvas").toDataURL()
          // DOM attributes have no ordering requirement.
          const node = el => [el.localName, Array.from(el.attributes, a => [a.name, a.value]).sort(),
            el.children.length ? Array.from(el.children, node) : el.textContent]
          return node(root.querySelector("svg"))
        }
        return { actual: chart.snapshot(), expected: oracle.snapshot(), table: first.querySelector("table").textContent,
          referenceTable: second.querySelector("table").textContent, image: image(first), referenceImage: image(second) }
      }, renderer)
      assert.deepEqual(actual, expected)
      assert.equal(table, referenceTable)
      assert.deepEqual(image, referenceImage)
    }
    const tip = page.locator("#first [role=tooltip]")
    // Compare retained-domain appends, coincident pixels, moving domains,
    // omissions and replacements that retain a suffix of previously drawn rows.
    assert.equal((await page.evaluate(() => apply("push", { id: "bike<&", x: 5, y: 5 }))).revision, 2)
    await compare()
    assert.equal(await page.evaluate(() => unchanged === first.querySelector('tbody tr:nth-child(2)') &&
      plot === first.querySelector('[data-scatter-plot]').firstElementChild && axes === first.querySelector('[data-layer="axes"]')), true)
    const center = await page.evaluate(renderer => {
      const bounds = first.querySelector(renderer).getBoundingClientRect()
      const scene = chart.snapshot()
      const [, x, y] = scene.marks.at(-1)
      const { plotRect, viewport } = scene.presentation
      return [bounds.x + (plotRect.x + x) * bounds.width / viewport.width, bounds.y + (plotRect.y + y) * bounds.height / viewport.height]
    }, renderer)
    await page.mouse.move(...center)
    await tip.waitFor({ state: "visible" })
    assert.match(await tip.innerText(), /bike<&[\s\S]*5[\s\S]*5/)
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden" })
    await page.evaluate(() => apply("push", [{ id: "same", x: 5, y: 5 }, { id: "unknown" }]))
    assert.equal((await page.evaluate(() => apply("push", [{ id: "discard" }, { id: "same", x: 0, y: 1 }]))).error, "duplicateId")
    await compare()
    await page.evaluate(() => apply("dispatch", { op: "select", expectedRevision: chart.committedRevision, id: "hi" }))
    await page.evaluate(() => apply("push", [{ id: "outside", x: 30, y: 20 }, { id: "new", x: 12, y: 1 }]))
    await compare()
    await page.evaluate(() => apply("setData", [{ id: "same", x: 5, y: 5 }, { id: "unknown" },
      { id: "outside", x: 30, y: 20 }, { id: "new", x: 12, y: 1 }, { id: "lo", x: -10, y: -10 }]))
    await compare()
    if (worker) {
      assert.deepEqual(await page.evaluate(() => workerTraffic), { shared: 1, moved: 2, full: 0 })
    } else {
      const counts = await page.evaluate(() => window.counts)
      assert.equal(counts.full, 1)
      assert.equal(counts.compact, 5)
      assert.equal(counts.chrome, renderer === "svg" ? 2 : 0)
    }
    await page.evaluate(() => apply("dispatch", { op: "resizeViewport", expectedRevision: chart.committedRevision, plot: { width: 220, height: 80 } }))
    await compare()
    await page.evaluate(() => { chart.dispose(); oracle.dispose() })
  }
  assert.equal(await page.evaluate(() => {
    // Custom owners can implement the patch protocol without a projection export.
    // A moving domain requests an authoritative full scene from that owner.
    let frames = 0
    const custom = { createOwner(request) {
      const owner = runtime.createOwner(request)
      return { delta: owner.delta.bind(owner), frame: () => { frames++; return owner.frame() },
        dispatch: owner.dispatch.bind(owner), dispose: owner.dispose.bind(owner), chrome: owner.chrome.bind(owner) }
    } }
    const chart = api.mountScatter(first, custom, { ...base, data: seed })
    chart.push({ id: "extreme", x: Number.MAX_VALUE, y: -Number.MAX_VALUE })
    if (chart.snapshot().xDomain[1] !== Number.MAX_VALUE) throw Error("Fallback projection")
    chart.dispose()
    return frames
  }), 2)
  assert.deepEqual(await page.evaluate(async () => {
    const worker = api.mountWorkerScatter(first, base, { renderer: "canvas" })
    try {
      const receipts = await Promise.all([worker.push(seed[0]), worker.push(seed[0]), worker.push(seed.slice(1))])
      await worker.presented(2)
      return [receipts, worker.snapshot().sourceMap.map(pair => pair[1])]
    } finally { worker.dispose() }
  }), [[{ revision: 1 }, { error: "duplicateId", id: "lo" }, { revision: 2 }], ["lo", "hi", "gap"]])
  console.log("Packed " + browserEngine + " retained scatter main/worker, SVG/Canvas, full-frame parity, table identity, hover and queued push passed.")
})
