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
    const request = { version: 3, capacity, plot, ...(idType && { idType }), commands: [] }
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
        const semantics = await chart.semanticScene(0, 3)
        return { initial, steps, semantics }
      } finally { chart.dispose() }
    }, { request, commands })
    assert.deepEqual(actual.initial, native.initial, name)
    assert.deepEqual(actual.steps, native.steps, name)
    const committed = commands.filter((_command, i) => "revision" in native.steps[i].result)
    const semantic = JSON.parse(execFileSync(resolve(cli), ["semantics", "0", "3"], { input: JSON.stringify({ ...request, commands: committed }), encoding: "utf8" }))
    assert.deepEqual(actual.semantics, semantic, name + " committed worker observations")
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
      hold: new Set(), held: [], commands: 0, frames: 0,
      take(type, last = false) {
        const index = last ? this.held.findLastIndex(e => e.type === type) : this.held.findIndex(e => e.type === type)
        if (index < 0) throw new Error("Missing delayed worker event: " + type)
        return this.held.splice(index, 1)[0]
      },
      release(type, last = false) { this.take(type, last).deliver() }
    }
    window.Worker = class extends native {
      set onmessage(handler) {
        super.onmessage = handler && (event => {
          const deliver = (data = event.data) => handler.call(this, data === event.data ? event : new MessageEvent("message", { data }))
          if (gate.hold.has(event.data.type)) gate.held.push({ type: event.data.type, data: event.data, deliver })
          else deliver()
        })
      }
      postMessage(message, ...options) {
        if (message.type === "command") gate.commands++
        if (message.type === "frame") gate.frames++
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
    window.chart = window.mount(example, { renderer: "svg" })
    window.peer = window.mount(example, { renderer: "canvas" }, "second")
    await Promise.all([chart.ready, peer.ready])
    gate.hold.add("frame")
  }, example)
  assert.deepEqual(await page.evaluate(() => chart.dispatch({ op: "remove", expectedRevision: 5, id: "trip-02" })), { revision: 6 })
  await page.waitForFunction(() => gate.held.some(e => e.type === "frame"))
  assert.deepEqual(await page.evaluate(() => chart.dispatch({ op: "select", expectedRevision: 6, id: "trip-08" })), { revision: 7 })
  const commands = await page.evaluate(() => gate.commands)
  // The point is gone from the data but not yet from the picture. A reader
  // can still read it, as revision 5, and cannot select it.
  await page.locator("#first circle[data-source-id='trip-02']").hover()
  const tip = page.locator("#first [role=tooltip]")
  assert.match(await tip.innerText(), /^trip-02\n/)
  assert.deepEqual(await page.evaluate(() => { const { hovered, sourceRevision } = chart.state(); return [hovered.id, sourceRevision] }), ["trip-02", 5])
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
  assert.equal(await tip.isVisible(), false, "the new picture closes a reading of the old one")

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

async function frameAdmission(page, renderer) {
  const frameArrived = () => page.waitForFunction(() => gate.held.some(event => event.type === "frame"))
  const push = async x => (await page.evaluate(x => chart.push({ id: "p" + x, x, y: 5 }), x)).revision
  async function checkDisplay(revision, xs) {
    const display = await page.evaluate(() => {
      const scene = chart.snapshot()
      const surface = document.querySelector("#first [data-scatter-plot] > :first-child")
      const { viewport, plotRect } = scene.presentation
      const painted = [2, 3, 4, 6, 7, 8, 9].filter(x => {
        if (surface.tagName.toLowerCase() === "svg") return !!surface.querySelector('circle[data-source-id="p' + x + '"]')
        const px = Math.floor((plotRect.x + plotRect.width * x / 10) * surface.width / viewport.width)
        const py = Math.floor((plotRect.y + plotRect.height / 2) * surface.height / viewport.height)
        const [r, g, b, a] = surface.getContext("2d").getImageData(px, py, 1, 1).data
        return r === 36 && g === 104 && b === 172 && a === 255
      })
      return [chart.presentedRevision, scene.sourceRevision, Number(surface.dataset.sourceRevision),
        Array.from(document.querySelectorAll("#first tbody tr"), row => row.cells[0].textContent), painted]
    })
    assert.deepEqual(display, [revision, revision, revision,
      ["low", "high", ...xs.map(x => "p" + x)], xs.slice().sort((a, b) => a - b)], renderer)
  }
  await page.evaluate(async renderer => {
    const rows = [{ id: "low", x: 0, y: 0 }, { id: "high", x: 10, y: 10 }, { id: "p2", x: 2, y: 5 }]
    window.chart = mount({ version: 3, capacity: 12, plot: { width: 160, height: 90 }, idType: "string",
      commands: [{ op: "appendBatch", expectedRevision: 0, rows }] }, { renderer, animation: { transition: false } })
    await chart.ready
    await chart.animation.ready
    gate.hold.add("frame")
  }, renderer)
  try {
    assert.equal(await push(4), 2)
    await frameArrived()
    await page.evaluate(() => {
      window.paints = Promise.all([chart.presented(2), chart.presented(3), chart.presented(4)])
      chart.animation.setPaused(true)
      window.oldFrame = gate.take("frame")
      oldFrame.deliver()
    })
    await checkDisplay(1, [2])
    assert.equal(await push(6), 3)
    await page.evaluate(() => chart.animation.setPaused(false))
    await frameArrived()
    assert.equal(await push(7), 4)
    await page.evaluate(() => {
      oldFrame.deliver() // duplicate of the reply consumed during pause
      gate.release("frame") // the reply for revision 3 is now behind the commit
    })
    await checkDisplay(1, [2])
    await frameArrived()
    await page.evaluate(() => gate.release("frame"))
    assert.deepEqual(await page.evaluate(() => paints), Array(3).fill({ revision: 4 }))
    await checkDisplay(4, [2, 4, 6, 7])

    // A real worker can recover the current scene even if an incremental
    // reply advertises revisions from another base.
    async function invalidDelta(wrongBase) {
      await frameArrived()
      return page.evaluate(wrongBase => {
        window.revisionWait = chart.presented(chart.committedRevision).then(r => r, e => ({ error: e.message }))
        const reply = gate.take("frame")
        if (!reply.data.delta) throw Error("Expected a real incremental frame")
        window.originalDelta = reply.data.delta
        const before = gate.frames
        const delta = wrongBase ? { ...originalDelta, baseRevision: 99, revision: 100 }
          : { ...originalDelta, revision: originalDelta.revision + 1 }
        reply.deliver({ ...reply.data, delta })
        return [gate.frames - before, chart.committedRevision, chart.presentationError?.message ?? null]
      }, wrongBase)
    }
    assert.equal(await push(8), 5)
    assert.deepEqual(await invalidDelta(true), [1, 5, null], "one full-frame retry at the known commit")
    await checkDisplay(4, [2, 4, 6, 7])
    await frameArrived()
    assert.equal(await page.evaluate(() => {
      const reply = gate.take("frame")
      reply.deliver()
      return !!reply.data.frame
    }), true)
    assert.deepEqual(await page.evaluate(() => revisionWait), { revision: 5 })
    await checkDisplay(5, [2, 4, 6, 7, 8])

    assert.equal(await push(9), 6)
    assert.deepEqual(await invalidDelta(false), [1, 6, null])
    await frameArrived()
    const failed = await page.evaluate(async () => {
      const reply = gate.take("frame")
      if (!reply.data.frame) throw Error("Full-frame retry returned a delta")
      const before = gate.frames
      // Even a delta for the right base cannot fulfill a full-frame request.
      reply.deliver({ type: "frame", id: reply.data.id, delta: originalDelta })
      return [await revisionWait, gate.frames - before]
    })
    assert.match(failed[0].error, /full|delta/i)
    assert.equal(failed[1], 0)
    await checkDisplay(5, [2, 4, 6, 7, 8])
    await page.evaluate(() => gate.hold.clear())
    assert.equal(await push(3), 7)
    assert.deepEqual(await page.evaluate(() => chart.presented(7)), { revision: 7 })
    const xs = [2, 4, 6, 7, 8, 9, 3]
    await checkDisplay(7, xs)
    for (const issue of ["disagreeing headers", "below request minimum"]) {
      const previous = await page.evaluate(() => chart.presentedRevision)
      await page.evaluate(async () => {
        gate.hold.add("frame")
        const receipt = await chart.dispatch({ op: "resizeViewport", plot: { width: 180, height: 90 },
          expectedRevision: chart.committedRevision })
        window.revisionWait = chart.presented(receipt.revision).then(() => null, error => error.message)
      })
      await frameArrived()
      const rejected = await page.evaluate(async issue => {
        const reply = gate.take("frame")
        if (!reply.data.frame) throw Error("Expected full frame after viewport resize")
        const { frame } = reply.data
        const target = frame.scene.sceneRevision
        const revisions = issue === "disagreeing headers"
          ? { sourceRevision: target + 50, sceneRevision: target }
          : { sourceRevision: target - 1, sceneRevision: target - 1 }
        const before = gate.frames
        reply.deliver({ ...reply.data, frame: { ...frame, scene: { ...frame.scene, ...revisions } } })
        return [await revisionWait, chart.committedRevision, gate.frames - before]
      }, issue)
      assert.match(rejected[0], /revision/i)
      assert.deepEqual(rejected.slice(1), [previous + 1, 0], issue)
      await checkDisplay(previous, xs)
      await page.evaluate(async () => {
        gate.hold.clear()
        const receipt = await chart.dispatch({ op: "resizeViewport", plot: { width: 160, height: 90 },
          expectedRevision: chart.committedRevision })
        await chart.presented(receipt.revision)
      })
      await checkDisplay(previous + 2, xs)
    }
  } finally {
    await page.evaluate(() => { gate.hold.clear(); chart.dispose() })
  }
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

async function invalidControlRevisions(page) {
  await page.evaluate(example => {
    gate.hold.add("ready")
    window.chart = mount(example)
    window.readyErrors = Promise.all([chart.ready, chart.presented(5)].map(p => p.then(() => null, e => e.message)))
  }, example)
  await page.waitForFunction(() => gate.held.some(event => event.type === "ready"))
  const init = await page.evaluate(async () => {
    gate.hold.clear()
    const reply = gate.take("ready")
    const { frame } = reply.data
    reply.deliver({ ...reply.data, frame: { ...frame, scene: { ...frame.scene, sourceRevision: 100 } } })
    return [await readyErrors, chart.committedRevision, chart.presentedRevision,
      document.querySelectorAll("#first [data-scatter-plot]").length]
  })
  for (const error of init[0]) assert.match(error, /revision/i)
  assert.deepEqual(init.slice(1), [0, 0, 0], "invalid initial headers cannot establish a revision or display")

  await page.evaluate(async example => {
    window.chart = mount(example)
    await chart.ready
    gate.hold.add("receipt")
    // This command did not change the worker. Corrupt only its reply.
    window.badReceipt = chart.dispatch({ op: "clear", expectedRevision: 0 }).then(() => null, e => e.message)
  }, example)
  await page.waitForFunction(() => gate.held.some(event => event.type === "receipt"))
  const receipt = await page.evaluate(async () => {
    gate.hold.clear()
    const reply = gate.take("receipt")
    reply.deliver({ ...reply.data, receipt: { revision: 0x100000000 } })
    return [await badReceipt, chart.committedRevision, chart.presentedRevision]
  })
  assert.match(receipt[0], /revision/i)
  assert.deepEqual(receipt.slice(1), [5, 5])
  assert.deepEqual(await page.evaluate(async () => {
    try {
      const accepted = await chart.push({ id: "new", x: 3, y: 1 })
      return await chart.presented(accepted.revision)
    } finally { chart.dispose() }
  }), { revision: 6 })
}

async function outputRecovery(page) {
  const actual = await page.evaluate(async () => {
    const empty = { version: 3, capacity: 12000, idType: "string", plot: { width: 90, height: 80 }, commands: [] }
    const chart = window.mount(empty, { renderer: "svg" })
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
    window.chart = window.mount({ version: 3, capacity: 1, plot: { width: 20, height: 20 }, commands: [] }, { source })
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
    for (const renderer of ["svg", "canvas"]) await frameAdmission(page, renderer)
    await initialization(page)
    await invalidControlRevisions(page)
    await outputRecovery(page)
    await transport(page)
    await reentrantDispatch(page)
    await congestedResize(page)
    assert.equal(await page.locator("#keep").innerText(), "Consumer content")
    console.log(`Packed module workers in ${browserEngine} ${browser.version()} matched ${count} native transitions. Both renderers, real interactions, reordered receipts, stale frames, cancellation, backpressure and output recovery passed.`)
  } finally { clearTimeout(timeout) }
})
