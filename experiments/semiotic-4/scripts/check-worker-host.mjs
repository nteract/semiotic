import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, cli] = process.argv.slice(2)
assert.ok(tarball && cli, "Usage: node scripts/check-worker-host.mjs <package.tgz> <native-cli>")
const read = async name => JSON.parse(await readFile(new URL(name, import.meta.url), "utf8"))
const { traces } = await read("../fixtures/live-scatter-v1.json")
const example = await read("../examples/live-scatter.json")

async function traceParity(page) {
  let count = 0
  for (const { name, capacity, plot, idType, steps } of traces) {
    const request = { version: 2, capacity, plot, ...(idType && { idType }), commands: [] }
    const commands = steps.map(step => step.command)
    const native = JSON.parse(execFileSync(resolve(cli), ["trace"], {
      input: JSON.stringify({ ...request, commands }), encoding: "utf8"
    }))
    const actual = await page.evaluate(async ({ request, commands }) => {
      const chart = window.mount(request)
      try {
        await chart.ready
        const initial = chart.snapshot()
        const steps = []
        for (const command of commands) {
          const result = await chart.dispatch(command)
          if ("revision" in result) await chart.presented(result.revision)
          steps.push({ result, snapshot: chart.snapshot() })
        }
        return { initial, steps }
      } finally { chart.dispose() }
    }, { request, commands })
    assert.deepEqual(actual.initial, native.initial, name)
    assert.deepEqual(actual.steps, native.steps, name)
    count += steps.length
  }
  return count
}

// Delay deliveries after the real worker has executed them. Even a handler
// removed by dispose can be invoked here to exercise stale ownership.
async function installGates(page) {
  await page.addInitScript(() => {
    const native = window.Worker
    const gate = window.gate = {
      hold: new Set(), held: [], commands: 0,
      release(type, last = false) {
        const index = last ? this.held.findLastIndex(e => e.type === type) : this.held.findIndex(e => e.type === type)
        if (index < 0) throw new Error("Missing delayed worker event: " + type)
        this.held.splice(index, 1)[0].deliver()
      }
    }
    window.Worker = class extends native {
      set onmessage(handler) {
        super.onmessage = handler && (event => {
          const deliver = () => handler.call(this, event)
          if (gate.hold.has(event.data.type)) gate.held.push({ type: event.data.type, deliver })
          else deliver()
        })
      }
      postMessage(message, ...options) {
        if (message.type === "command") gate.commands++
        return super.postMessage(message, ...options)
      }
    }
  })
  await page.reload()
  await page.evaluate(async () => {
    const { mountWorkerScatter } = await import("@semiotic-experiment/scatter-host")
    window.mount = (request, options = {}, id = "first") =>
      mountWorkerScatter(document.getElementById(id), request, options)
    window.observe = promise => promise.then(() => "resolved", error => error.name)
  })
}

async function exerciseInteraction(page, renderer) {
  await page.evaluate(async ({ renderer, example }) => {
    window.chart = window.mount(example, { renderer })
    await chart.ready
  }, { renderer, example })
  const coords = await page.evaluate(() => {
    const scene = chart.snapshot()
    const [id] = scene.sourceMap.find(([, name]) => name === "trip-02")
    const [, x, y] = scene.marks.find(mark => mark[0] === id)
    const plot = document.querySelector("#first [data-scatter-plot]")
    const box = plot.querySelector("canvas, svg").getBoundingClientRect()
    const { viewport, plotRect } = scene.presentation
    return { x: box.x + (plotRect.x + x) * box.width / viewport.width,
      y: box.y + (plotRect.y + y) * box.height / viewport.height }
  })
  await page.mouse.move(coords.x, coords.y)
  const tooltip = page.locator("#first [role=tooltip]")
  await tooltip.waitFor({ state: "visible" })
  assert.match(await tooltip.innerText(), /Travel time \(min\): 17/)
  await page.mouse.click(coords.x, coords.y)
  assert.deepEqual(await page.evaluate(() => chart.presented(6)), { revision: 6 })
  const plot = page.locator("#first [data-scatter-plot]")
  await plot.focus()
  await plot.press("ArrowRight")
  assert.deepEqual(await page.evaluate(() => chart.presented(7)), { revision: 7 })
  assert.equal(await page.evaluate(() => {
    const scene = chart.snapshot()
    return new Map(scene.sourceMap).get(scene.selected)
  }), "trip-03")
  await plot.press("Escape")
  await page.evaluate(() => chart.presented(8))
  await tooltip.waitFor({ state: "hidden" })
  assert.equal(await page.locator("#first tbody tr").count(), 7)
  await page.evaluate(() => chart.dispose())
}

async function races(page) {
  await page.evaluate(async example => {
    window.chart = window.mount(example)
    window.peer = window.mount(example, { renderer: "canvas" }, "second")
    await Promise.all([chart.ready, peer.ready])
    gate.hold.add("frame")
  }, example)
  assert.deepEqual(await page.evaluate(() => chart.dispatch({ op: "remove", expectedRevision: 5, id: "trip-02" })), { revision: 6 })
  await page.waitForFunction(() => gate.held.some(e => e.type === "frame"))
  assert.deepEqual(await page.evaluate(() => chart.dispatch({ op: "select", expectedRevision: 6, id: "trip-08" })), { revision: 7 })
  const commands = await page.evaluate(() => gate.commands)
  await page.locator("#first circle[data-source-id='trip-02']").click()
  await page.locator("#first [data-scatter-plot]").press("End")
  assert.equal(await page.evaluate(() => gate.commands), commands)
  assert.deepEqual(await page.evaluate(() => {
    window.waited = Promise.all([chart.presented(6), chart.presented(6)])
    gate.release("frame")
    return [chart.committedRevision, chart.presentedRevision]
  }), [7, 5])
  await page.waitForFunction(() => gate.held.some(e => e.type === "frame"))
  assert.deepEqual(await page.evaluate(async () => {
    gate.hold.clear()
    gate.release("frame")
    return [await waited, chart.skippedPresentations, peer.presentedRevision]
  }), [[{ revision: 7 }, { revision: 7 }], 1, 5])

  // Reorder acknowledgements for two dispatched writes. Each promise must
  // receive its own receipt, while the displayed revision only moves forward.
  await page.evaluate(() => {
    gate.hold.add("receipt")
    window.acks = Promise.all([chart.dispatch({ op: "clear", expectedRevision: 7 }),
      chart.dispatch({ op: "clear", expectedRevision: 8 })])
  })
  await page.waitForFunction(() => gate.held.filter(e => e.type === "receipt").length === 2)
  assert.deepEqual(await page.evaluate(async () => {
    gate.release("receipt", true)
    await chart.presented(9)
    gate.release("receipt")
    gate.hold.clear()
    return [await acks, chart.presentedRevision]
  }), [[{ revision: 8 }, { revision: 9 }], 9])

  // Command receipts and presentation waits may fill their two limits independently.
  await page.evaluate(() => {
    gate.hold.add("receipt")
    window.pending = Array.from({ length: 64 }, () => observe(chart.dispatch({ op: "clear", expectedRevision: 0 })))
    window.paints = Array.from({ length: 64 }, () => observe(chart.presented(10)))
  })
  assert.deepEqual(await page.evaluate(() => chart.dispatch({ op: "clear", expectedRevision: 0 })), { error: "queueFull" })
  assert.deepEqual(await page.evaluate(async () => {
    const full = await chart.presented(10).then(() => "resolved", err => err.diagnostic.error)
    const displayed = await chart.presented(9)
    const invalid = await observe(chart.presented(-1))
    chart.dispose()
    chart.dispose()
    const disposed = new Set(await Promise.all([...pending, ...paints, observe(chart.presented(-1)),
      observe(chart.setData([])), observe(chart.push([])), observe(chart.dispatch({ op: "clear", expectedRevision: 9 }))]))
    return [full, displayed, invalid, [...disposed]]
  }), ["queueFull", { revision: 9 }, "RangeError", ["InvalidStateError"]])
  await page.evaluate(() => {
    // Release late receipts into the disposed handler if any were already delivered.
    gate.hold.clear()
    while (gate.held.length) gate.held.shift().deliver()
    peer.dispose()
  })
}

async function initialization(page) {
  await page.evaluate(example => {
    gate.hold.add("ready")
    const previous = window.mount(example)
    window.old = previous
    window.settled = Promise.all([observe(previous.ready), observe(previous.presented(5)),
      observe(previous.dispatch({ op: "clear", expectedRevision: 5 }))])
  }, example)
  await page.waitForFunction(() => gate.held.some(e => e.type === "ready"))
  assert.deepEqual(await page.evaluate(async example => {
    old.dispose()
    gate.hold.clear()
    window.chart = window.mount(example)
    await chart.ready
    gate.release("ready")
    return [await settled, chart.presentedRevision, document.querySelectorAll("#first [data-semiotic-scatter]").length]
  }, example), [["InvalidStateError", "InvalidStateError", "InvalidStateError"], 5, 1])
  await page.evaluate(() => chart.dispose())
  const missing = await page.evaluate(async example => {
    const broken = window.mount(example, { source: "./missing-engine.wasm" })
    const all = await Promise.all([broken.ready, broken.presented(5), broken.dispatch({ op: "clear", expectedRevision: 5 })]
      .map(p => p.then(() => "resolved", err => err.message)))
    broken.dispose()
    return all
  }, example)
  assert.equal(missing.length, 3)
  for (const message of missing) assert.match(message, /HTTP 404/)
  assert.equal(await page.locator("#first [data-semiotic-scatter]").count(), 0)
  assert.equal(await page.evaluate(example => {
    const original = window.Worker
    try {
      window.Worker = undefined
      try { window.mount(example) } catch (error) { return error.diagnostic.error }
    } finally { window.Worker = original }
  }, example), "workerUnavailable")
}

async function outputRecovery(page) {
  const actual = await page.evaluate(async () => {
    const empty = { version: 2, capacity: 12000, idType: "string", plot: { width: 90, height: 80 }, commands: [] }
    const chart = window.mount(empty)
    try {
      await chart.ready
      const rows = Array.from({ length: 12000 }, (_, i) => ({ id: "&".repeat(240) + i, x: 1, y: 1 }))
      const committed = await chart.dispatch({ op: "replace", rows, expectedRevision: 0 })
      // A compact patch can publish the string IDs without repeating their escaped
      // representation in a full SVG. Force a full frame on resize to test recovery.
      const compact = await chart.presented(1)
      const recoveredPresentation = chart.presented(3)
      await chart.dispatch({ op: "resizeViewport", plot: { width: 100, height: 90 }, expectedRevision: 1 })
      const error = await chart.presented(2).then(() => null, err => err.diagnostic.error)
      const previous = await chart.presented(1)
      const sceneRevision = chart.snapshot().sourceRevision
      const recovery = await chart.dispatch({ op: "clear", expectedRevision: 2 })
      return [committed, compact, error, previous, sceneRevision, recovery, await recoveredPresentation, chart.presentationError]
    } finally { chart.dispose() }
  })
  assert.deepEqual(actual, [{ revision: 1 }, { revision: 1 }, "outputTooLarge", { revision: 1 }, 1, { revision: 3 }, { revision: 3 }, null])
}

async function transport(page) {
  const started = page.waitForEvent("worker")
  await page.evaluate(async () => {
    const source = await WebAssembly.compileStreaming(fetch("/package/dist/semiotic_scatter_wasm.wasm"))
    gate.hold.add("ready")
    gate.hold.add("receipt")
    window.chart = window.mount({ version: 2, capacity: 1, plot: { width: 20, height: 20 }, commands: [] }, { source })
    const row = { id: 1, x: 2, y: 3 }
    window.firstReceipt = chart.dispatch({ op: "append", expectedRevision: 0, row })
    row.id = 99
  })
  const worker = await started
  await page.waitForFunction(() => ["ready", "receipt"].every(type => gate.held.some(e => e.type === type)))
  const result = await page.evaluate(async () => {
    gate.hold.clear()
    // Deliver the same genuine receipt twice before readiness.
    gate.held.find(e => e.type === "receipt").deliver()
    gate.release("receipt")
    gate.release("ready")
    await chart.ready
    const receipt = await firstReceipt
    await chart.presented(1)
    const invalid = await chart.dispatch({ op: "update", expectedRevision: 1, row: { id: 1, x() {} } })
    return [receipt, chart.snapshot().rows, invalid]
  })
  assert.deepEqual(result, [{ revision: 1 }, [{ id: 1, x: 2, y: 3 }], { error: "invalidInput" }])
  await page.evaluate(() => {
    gate.hold.add("fatal")
    gate.hold.add("receipt")
    window.future = Promise.all([chart.presented(10), chart.push({ id: 2, x: 3, y: 4 })]
      .map(promise => promise.then(() => "resolved", error => error.message)))
  })
  await page.waitForFunction(() => gate.held.some(e => e.type === "receipt"))
  await worker.evaluate(() => self.dispatchEvent(new MessageEvent("messageerror")))
  await page.waitForFunction(() => gate.held.some(e => e.type === "fatal"))
  const errors = await page.evaluate(async () => {
    gate.hold.clear()
    gate.release("fatal")
    gate.release("receipt")
    const afterStop = await chart.presented(1).then(() => "resolved", err => err.message)
    return [...(await future), afterStop]
  })
  for (const error of errors) assert.match(error, /could not deserialize its input/)
  assert.match(await page.evaluate(() => chart.presentationError.message), /could not deserialize its input/)
  assert.equal(await page.locator("#first [data-semiotic-scatter]").count(), 0)
}

// Reading an authored property can synchronously dispatch or dispose, including
// when the browser reads it to structured-clone the command for its worker.
async function reentrantDispatch(page) {
  const values = await page.evaluate(async example => {
    const chart = window.mount(example)
    try {
      await chart.ready
      const stale = { op: "clear", expectedRevision: 0 }
      const requests = Array.from({ length: 63 }, () => chart.dispatch(stale))
      let nested
      const outer = chart.dispatch({
        get op() {
          nested ??= chart.dispatch(stale)
          return "clear"
        },
        expectedRevision: 0
      })
      const [receipts, outerReply, nestedReply] = await Promise.all([Promise.all(requests), outer, nested])
      const future = observe(chart.presented(12))
      const disposed = observe(chart.dispatch({
        get op() {
          chart.dispose()
          return "clear"
        },
        expectedRevision: 0
      }))
      return [receipts.every(receipt => receipt.error === "staleRevision"), outerReply.error, nestedReply.error,
        await disposed, await future]
    } finally { chart.dispose() }
  }, example)
  assert.deepEqual(values, [true, "staleRevision", "queueFull", "InvalidStateError", "InvalidStateError"])
}

async function congestedResize(page) {
  const scene = JSON.parse(execFileSync(resolve(cli), ["scene"], { input: JSON.stringify(example), encoding: "utf8" }))
  const outer = scene.presentation.viewport.width
  await page.evaluate(async ({ example, outer }) => {
    document.getElementById("first").style.width = outer + "px"
    window.chart = window.mount(example, { autoResize: true })
    await chart.ready
    window.afterLayout = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await afterLayout()
  }, { example, outer })
  for (const difference of [0, 48]) {
    await page.evaluate(async ({ outer, difference }) => {
      gate.hold.add("receipt")
      window.stale = Promise.all(Array.from({ length: 64 }, () => chart.dispatch({ op: "clear", expectedRevision: 0 })))
      const element = document.getElementById("first")
      element.style.width = (outer - 90) + "px"
      await afterLayout()
      element.style.width = (outer - difference) + "px"
      await afterLayout()
    }, { outer, difference })
    await page.waitForFunction(() => gate.held.filter(e => e.type === "receipt").length === 64)
    const state = await page.evaluate(async difference => {
      gate.hold.clear()
      while (gate.held.length) gate.held.shift().deliver()
      const rejected = await stale
      if (difference) await chart.presented(6)
      await afterLayout()
      return [rejected.every(r => r.error === "staleRevision"), chart.snapshot().plot.width, chart.committedRevision]
    }, difference)
    assert.deepEqual(state, [true, scene.plot.width - difference, difference ? 6 : 5])
  }
  await page.evaluate(() => { chart.dispose(); document.getElementById("first").style.removeProperty("width") })
}

await withPackedBrowser(tarball, async ({ page, browser, browserEngine }) => {
  // Bound promise-based browser checks so a regression yields a diagnostic.
  const timeout = setTimeout(() => void page.close(), 120000)
  try {
    await installGates(page)
    const count = await traceParity(page)
    await exerciseInteraction(page, "svg")
    await exerciseInteraction(page, "canvas")
    await races(page)
    await initialization(page)
    await outputRecovery(page)
    await transport(page)
    await reentrantDispatch(page)
    await congestedResize(page)
    assert.equal(await page.locator("#keep").innerText(), "Consumer content")
    console.log(`Packed module workers in ${browserEngine} ${browser.version()} matched ${count} native transitions. Both renderers, real interactions, reordered receipts, stale frames, cancellation, backpressure and output recovery passed.`)
  } finally { clearTimeout(timeout) }
})
