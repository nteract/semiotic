// The parts of the host core that need no document. Run after a build:
// the tests read the compiled modules a host vendors, not the sources.
import assert from "node:assert/strict"
import { test } from "node:test"
import { errorText, HostError } from "../dist/core/errors.js"
import { cursorIndex, navigationIntent, PAGE_STEP, pointerMoved } from "../dist/core/keyboard.js"
import { compileWasm, encodeJson, engineFault, packagedModule, readOutput, seatEngine, wasmPort, writeInput } from "../dist/core/loader.js"
import { recordIndex } from "../dist/core/record-index.js"
import { INPUT_OFFSET, REPLY_OFFSET, trappingEngine, trappingPort } from "./trapping-engine.mjs"
import { ThemeError } from "../dist/core/theme.js"
import { isContributorReading, observeSemanticPages } from "../dist/core/semantic.js"

test("the first move after keyboard use can have zero deltas, a stationary redraw cannot take over", () => {
  const move = { type: "pointermove", clientX: 80, clientY: 20, movementX: 0, movementY: 0 }
  assert.equal(pointerMoved({ ...move, type: "pointerover" }), false)
  assert.equal(pointerMoved(move), true)
  assert.equal(pointerMoved(move, { x: 80, y: 20 }), false)
  assert.equal(pointerMoved(move, { x: 80, y: 21 }), true)
})

test("a paused replacement cannot join two semantic pages with the same revision", async () => {
  const owner = {
    state: () => ({ generation: 0 }),
    semanticScene: offset => ({ sourceGeneration: offset, sourceRevision: 1, table: { nextOffset: offset ? null : 1 } })
  }
  const pages = observeSemanticPages(owner, { pageSize: 1 })
  assert.equal((await pages.next()).value.sourceGeneration, 0)
  await assert.rejects(pages.next(), /chart changed/)
})

test("a delayed semantic page cannot outlive a same-generation correction", async () => {
  let sourceRevision = 1
  const owner = {
    state: () => ({ generation: 0, sourceRevision }),
    semanticScene() {
      queueMicrotask(() => sourceRevision++)
      return { sourceRevision, table: { nextOffset: null } }
    }
  }
  await assert.rejects(observeSemanticPages(owner).next(), /chart changed/)
})

const key = (name, modifiers = {}) => ({ key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...modifiers })
const refusal = (code, operation) => assert.throws(operation, error => error instanceof HostError && error.code === code)

test("every host error carries a code and its whole diagnostic", () => {
  const plain = new HostError({ error: "queueFull", pending: 3 })
  assert.equal(plain.code, "queueFull")
  assert.equal(plain.message, "queueFull")
  assert.deepEqual(plain.diagnostic, { error: "queueFull", pending: 3 })
  assert.equal(new HostError({ error: "wasmLoadFailed" }, "Could not load WASM").message, "Could not load WASM")
  const theme = new ThemeError("invalidTheme", "unknownMember", "$.color.nope", "not a theme member")
  assert.ok(theme instanceof HostError)
  assert.equal(theme.name, "ThemeError")
  assert.equal(theme.code, "unknownMember")
  assert.equal(theme.diagnostic.error, "invalidTheme")
  assert.match(theme.message, /invalidTheme at \$\.color\.nope: not a theme member/)
  assert.equal(errorText(theme), theme.message)
  assert.equal(errorText({ toString: () => "plain" }), "plain")
})

test("the same keys mean the same thing in every chart", () => {
  assert.deepEqual(navigationIntent(key("Escape")), { kind: "dismiss" })
  assert.deepEqual(navigationIntent(key("Home")), { kind: "first" })
  assert.deepEqual(navigationIntent(key("End")), { kind: "last" })
  assert.deepEqual(navigationIntent(key("PageDown")), { kind: "pageNext" })
  assert.deepEqual(navigationIntent(key("PageUp")), { kind: "pagePrevious" })
  for (const name of ["ArrowRight", "ArrowDown"]) assert.deepEqual(navigationIntent(key(name)), { kind: "next" })
  for (const name of ["ArrowLeft", "ArrowUp"]) assert.deepEqual(navigationIntent(key(name)), { kind: "previous" })
  assert.deepEqual(navigationIntent(key("ArrowUp", { shiftKey: true })), { kind: "axis", key: "ArrowUp" })
  // A key with Alt, Control or Meta belongs to the browser or assistive technology.
  for (const modifier of ["altKey", "ctrlKey", "metaKey"]) {
    for (const name of ["ArrowRight", "Home", "Escape", "PageDown"]) assert.equal(navigationIntent(key(name, { [modifier]: true })), null)
  }
  for (const name of ["a", "Enter", " ", "Tab"]) assert.equal(navigationIntent(key(name)), null)
})

test("a cursor stops at both ends and enters from the side the key points to", () => {
  const move = (kind, current, count = 25) => cursorIndex({ kind }, current, count)
  assert.equal(move("next", -1), 0)
  assert.equal(move("pageNext", -1), PAGE_STEP - 1)
  assert.equal(move("previous", -1), 24)
  assert.equal(move("pagePrevious", -1), 24)
  assert.equal(move("next", 24), 24)
  assert.equal(move("pageNext", 20), 24)
  assert.equal(move("previous", 0), 0)
  assert.equal(move("pagePrevious", 4), 0)
  assert.equal(move("pageNext", 3), 3 + PAGE_STEP)
  assert.equal(move("first", 12), 0)
  assert.equal(move("last", 12), 24)
  assert.equal(move("next", 0, 0), null)
  assert.equal(cursorIndex({ kind: "dismiss" }, 3, 25), null)
  assert.equal(cursorIndex({ kind: "axis", key: "ArrowUp" }, 3, 25), null)
})

test("a request that JSON would silently change is refused", () => {
  assert.equal(new TextDecoder().decode(encodeJson({ rows: [1, null, "é"] }, 64)), '{"rows":[1,null,"é"]}')
  for (const bad of [{ x: NaN }, { x: Infinity }, { x: undefined }, [() => 1], { id: 1n }, { tag: Symbol("s") }, undefined]) {
    refusal("invalidInput", () => encodeJson(bad, 1024))
  }
  refusal("inputTooLarge", () => encodeJson("x".repeat(40), 16))
  // Three bytes per character: under the character count, over the byte limit.
  refusal("inputTooLarge", () => encodeJson("€".repeat(10), 16))
})

function engine({ version = 1, pages = 1, reserve } = {}) {
  const memory = new WebAssembly.Memory({ initial: pages })
  let length = 0
  const exports = {
    memory,
    abi: () => version,
    input: reserve ?? (size => { length = size; return 16 }),
    echo: () => 0,
    out_ptr: () => 16,
    out_len: () => length
  }
  return { instance: { exports: Object.freeze(exports) }, memory, setLength(n) { length = n } }
}
const names = { version: "abi", input: "input", outputPtr: "out_ptr", outputLen: "out_len" }

test("an engine is read through one port, and anything else is incompatible", () => {
  const { instance } = engine()
  const port = wasmPort(instance, names, 1, ["echo"])
  writeInput(port, new TextEncoder().encode('{"ok":true}'))
  assert.equal(readOutput(port, 1024), '{"ok":true}')
  refusal("incompatibleWasm", () => readOutput(port, 4))
  refusal("incompatibleWasm", () => wasmPort(engine({ version: 2 }).instance, names, 1))
  refusal("incompatibleWasm", () => wasmPort(instance, names, 1, ["missing"]))
  refusal("incompatibleWasm", () => wasmPort({ exports: { ...instance.exports, memory: {} } }, names, 1))
  refusal("incompatibleWasm", () => wasmPort({ exports: {} }, names, 1))
})

test("input the engine refuses or cannot hold never reaches its memory", () => {
  const refused = wasmPort(engine({ reserve: () => 0 }).instance, names, 1)
  refusal("inputTooLarge", () => writeInput(refused, new Uint8Array(4)))
  const outside = wasmPort(engine({ reserve: () => 65536 - 2 }).instance, names, 1)
  refusal("inputTooLarge", () => writeInput(outside, new Uint8Array(4)))
  const far = engine()
  const port = wasmPort(far.instance, names, 1)
  far.setLength(65536)
  refusal("incompatibleWasm", () => readOutput(port, 1 << 20))
})

test("a compiled module passes through and a failed download says why", async t => {
  // The smallest module: the magic number and version 1.
  const module = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))
  assert.equal(await compileWasm(module, "test"), module)
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  let calls = 0
  globalThis.fetch = async () => { calls++; return new Response("missing", { status: 404 }) }
  await assert.rejects(compileWasm("https://example.invalid/engine.wasm", "test chart"), error =>
    error instanceof HostError && error.code === "wasmLoadFailed" && error.diagnostic.status === 404 &&
    error.message === "Could not load test chart WASM (HTTP 404)")
  // A packaged module is fetched once per page, and a failure is retried on the next call.
  const packaged = packagedModule(() => new URL("https://example.invalid/engine.wasm"), "test chart")
  await assert.rejects(packaged())
  await assert.rejects(packaged())
  assert.equal(calls, 3)
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
  calls = 0
  globalThis.fetch = async () => { calls++; return new Response(bytes, { status: 200, headers: { "content-type": "application/octet-stream" } }) }
  const first = await packaged()
  assert.ok(first instanceof WebAssembly.Module)
  assert.equal(await packaged(), first)
  assert.equal(calls, 1)
})

test("a chart's observations tell listeners only of what they can read", async () => {
  const { chartObservations } = await import("../dist/core/observations.js")
  const heard = []
  const store = chartObservations(state => heard.push(state))
  const initial = store.state()
  assert.deepEqual(initial, { generation: 0, sourceRevision: 0, presentationRevision: 0, hovered: null, hoverRun: null, focused: null, selected: null,
    brushed: null, brushing: false, hidden: [] })
  assert.ok(Object.isFrozen(initial) && Object.isFrozen(initial.hidden))
  const cells = ["A", "4"]
  assert.equal(store.update({ hovered: { id: "a", cells } }), true)
  assert.equal(heard.length, 1)
  assert.equal(heard[0], store.state())
  assert.deepEqual(heard[0].hovered, { id: "a", cells: ["A", "4"] })
  assert.equal(heard[0].presentationRevision, 1)
  // The published mark is a frozen copy: a host's later edits do not reach a listener.
  cells[0] = "changed"
  assert.equal(store.state().hovered.cells[0], "A")
  assert.ok(Object.isFrozen(store.state().hovered) && Object.isFrozen(store.state().hovered.cells))
  // The same mark again is no change.
  assert.equal(store.update({ hovered: { id: "a", cells: ["A", "4"] } }), false)
  assert.equal(heard.length, 1)
  const also = []
  const stop = store.subscribe(state => also.push(state.selected?.id ?? null))
  store.update({ selected: { id: "b", cells: ["B", "2"] } })
  store.update({ selected: null, sourceRevision: 1 })
  stop()
  store.update({ focused: { id: "c", cells: [] } })
  assert.deepEqual(also, ["b", null])
  assert.equal(store.state().presentationRevision, 4)
  assert.equal(store.state().sourceRevision, 1)
  assert.throws(() => store.subscribe("nope"), TypeError)
  // What is brushed and hidden is published as frozen copies, and the same again is no change.
  const span = [2, 5], names = ["Night"]
  assert.equal(store.update({ brushed: { x: span }, brushing: true }), true)
  span[0] = 9
  assert.deepEqual([store.state().brushed, store.state().brushing], [{ x: [2, 5] }, true])
  assert.ok(Object.isFrozen(store.state().brushed) && Object.isFrozen(store.state().brushed.x))
  assert.equal(store.update({ brushed: { x: [2, 5] }, brushing: true }), false)
  // The end of a drag is a change of its own, with the same extent.
  assert.equal(store.update({ brushed: { x: [2, 5] }, brushing: false }), true)
  assert.equal(store.update({ brushed: { x: [2, 5], y: [0, 1] } }), true)
  assert.equal(store.update({ brushed: null }), true)
  assert.equal(store.update({ brushed: null }), false)
  assert.equal(store.update({ hidden: names }), true)
  names.push("Day")
  assert.deepEqual(store.state().hidden, ["Night"])
  assert.ok(Object.isFrozen(store.state().hidden))
  assert.equal(store.update({ hidden: ["Night"] }), false)
  assert.equal(store.update({ hidden: [] }), true)
  assert.equal(store.state().presentationRevision, 10)
  store.dispose()
  assert.equal(store.update({ hovered: null, generation: 9 }), false)
  assert.throws(() => store.subscribe(() => {}), /disposed/)
  // A disposed chart still answers with what it last held.
  assert.deepEqual([store.state().brushed, store.state().hidden], [null, []])
})

test("revised cells are a new reading on the same mark", async () => {
  const { chartObservations } = await import("../dist/core/observations.js")
  for (const role of ["hovered", "focused", "selected"]) {
    const store = chartObservations()
    const mark = { id: "7", sourceId: 7, cells: ["A", "4"] }
    store.update({ [role]: mark })
    const before = store.state()
    assert.equal(store.update({ [role]: { ...mark, cells: ["A", "5"] } }), true)
    assert.deepEqual(before[role].cells, ["A", "4"])
    assert.deepEqual(store.state()[role].cells, ["A", "5"])
    assert.equal(store.state().hoverRun, before.hoverRun)
    assert.equal(store.update({ [role]: { ...mark, sourceId: "7", cells: ["A", "5"] } }), true)
    if (role === "hovered") assert.equal(store.state().hoverRun, "continuing")
  }
})

test("a listener can change the chart without skipping a reading for the next listener", async () => {
  const { chartObservations } = await import("../dist/core/observations.js")
  const store = chartObservations()
  const heard = []
  store.subscribe(state => {
    if (state.presentationRevision === 1) {
      store.update({ selected: state.focused })
      stop()
      store.subscribe(() => heard.push("late"))
    }
  })
  store.subscribe(state => heard.push(state.presentationRevision))
  const stop = store.subscribe(() => heard.push("stopped"))
  store.update({ focused: { id: "a", cells: ["A"] } })
  assert.deepEqual(heard, [1, 2])
  store.update({ selected: null })
  assert.deepEqual(heard, [1, 2, 3, "late"])
})

test("geometry subscriptions are independent and end at disposal", async () => {
  const { chartObservations } = await import("../dist/core/observations.js")
  const store = chartObservations()
  let calls = 0
  const listener = () => calls++
  const stop = store.subscribeGeometry(listener)
  store.subscribeGeometry(listener)
  store.geometryChanged()
  stop()
  stop()
  store.geometryChanged()
  assert.equal(calls, 3)
  store.dispose()
  assert.throws(() => store.subscribeGeometry(listener), /disposed/)
  store.geometryChanged()
  assert.equal(calls, 3)
})

test("a run of hovers is tagged first once and continuing after", async () => {
  const { chartObservations } = await import("../dist/core/observations.js")
  const { HOVER_RUN_GRACE_MS, hoverRunTracker } = await import("../dist/core/hover-run.js")
  assert.equal(HOVER_RUN_GRACE_MS, 300)
  let time = 1000
  const store = chartObservations(undefined, () => time)
  const mark = id => ({ id, cells: [id] })
  const runs = []
  store.subscribe(state => runs.push(state.hoverRun))
  store.update({ hovered: mark("a") })
  // The same mark again, a focus change and a selection leave the run as it is.
  store.update({ hovered: mark("a") })
  store.update({ focused: mark("a") })
  store.update({ selected: mark("a") })
  store.update({ hovered: mark("b") })
  store.update({ hovered: null })
  // Crossing the gap between two marks within the grace period continues the run.
  time += 300
  store.update({ hovered: mark("c") })
  store.update({ hovered: null })
  // A longer pause starts another.
  time += 301
  store.update({ hovered: mark("c") })
  assert.deepEqual(runs, ["first", "first", "first", "continuing", null, "continuing", null, "first"])
  // A host cannot set the tag itself.
  store.update({ hoverRun: "continuing", sourceRevision: 7 })
  assert.equal(store.state().hoverRun, "first")

  const tracker = hoverRunTracker(() => time, 50)
  assert.equal(tracker.enter("x"), "first")
  assert.equal(tracker.enter("x"), "first")
  tracker.leave()
  tracker.leave()
  time += 51
  assert.equal(tracker.enter("x"), "first")
  assert.equal(tracker.enter("y"), "continuing")
})

test("a listener that throws does not stop the chart or the listeners after it", async () => {
  const { chartObservations } = await import("../dist/core/observations.js")
  const store = chartObservations(() => { throw new Error("listener failed") })
  const heard = []
  store.subscribe(state => heard.push(state.generation))
  const reported = [], original = globalThis.reportError
  globalThis.reportError = error => reported.push(error.message)
  try {
    assert.equal(store.update({ generation: 1 }), true)
  } finally {
    globalThis.reportError = original
  }
  assert.deepEqual(heard, [1])
  assert.deepEqual(reported, ["listener failed"])
})

test("the layout hosts report a stopped engine and let go of it", async () => {
  const { loadEngine } = await import("../../layout-feed/engine.mjs")
  const { loadRectPresentation } = await import("../../layout-feed/rect-view.mjs")
  const { loadFramePresentation } = await import("../../layout-feed/frame-view.mjs")
  const stopped = { code: "engineFault", message: /engine stopped and cannot continue: / }
  const feed = await loadEngine(trappingPort("feed", { traps: ["feed_open"], constants: { feed_present: 0, feed_close: 0 } }))
  assert.equal(feed.call("feed_present"), "{}")
  assert.throws(() => feed.call("feed_open", new Uint8Array(4)), stopped)
  assert.throws(() => feed.call("feed_present"), stopped)
  feed.dispose()
  assert.throws(() => feed.call("feed_present"), stopped)

  const hosted = { ...stopped, name: "HostError" }
  const rect = await loadRectPresentation(trappingPort("view", { traps: ["view_open"], constants: { view_abi: 2, view_present: 0, view_close: 0 } }))
  assert.deepEqual(rect.present(), {})
  assert.throws(() => rect.open({}, {}), hosted)
  assert.throws(() => rect.present(), hosted)

  const frame = await loadFramePresentation(trappingPort("view", { traps: ["frame_open"], constants: { view_abi: 2, frame_sizes: 0, frame_close: 0 } }))
  assert.deepEqual(frame.sizes({ plot: { width: 10, height: 10 } }), {})
  assert.throws(() => frame.open({ chart: "bar" }), hosted)
  assert.throws(() => frame.sizes({ plot: { width: 10, height: 10 } }), hosted)

  // A module from before charts shared an instance would give every chart the same state.
  const unsupported = { code: "incompatibleWasm" }
  await assert.rejects(loadEngine(trappingPort("feed", { constants: { feed_open: 0 } })), unsupported)
  await assert.rejects(loadEngine(trappingPort("feed", { constants: { feed_open: 0, feed_close: 0 } }), { motionRoutes: true }), unsupported)
  await assert.rejects(loadRectPresentation(trappingPort("view", { version: "view_abi", constants: { view_close: 0 } })), unsupported)
  await assert.rejects(loadFramePresentation(trappingPort("view", { version: "view_abi", constants: { frame_open: 0, frame_sizes: 0 } })), unsupported)
})

test("charts share one instance of a module, and a stopped one is replaced for the charts that can carry on", async () => {
  const { loadEngine } = await import("../../layout-feed/engine.mjs")
  const { loadFramePresentation } = await import("../../layout-feed/frame-view.mjs")
  const stopped = { code: "engineFault", message: /engine stopped and cannot continue: / }
  const shared = { code: "engineFault", message: /another chart stopped the engine they shared/ }
  // The module's second push stops it, in whichever chart makes that call: both charts are in one instance.
  const keeping = await WebAssembly.compile(trappingPort("feed", { trapAfterFirst: "feed_push", constants: { feed_open: 0, feed_close: 0 } }))
  const first = await loadEngine(keeping), second = await loadEngine(keeping)
  assert.equal(first.call("feed_push"), "{}")
  assert.throws(() => second.call("feed_push"), stopped)
  // The first chart's data went with the instance. It says so without entering an engine.
  assert.throws(() => first.call("feed_open"), shared)
  assert.throws(() => first.call("feed_open"), shared)
  // A chart mounted afterwards is given a fresh instance, and an older chart leaving does not disturb it.
  const third = await loadEngine(keeping)
  first.dispose()
  second.dispose()
  assert.equal(third.call("feed_push"), "{}")
  third.dispose()

  // An engine that keeps nothing between calls carries on in the fresh instance.
  const solving = await WebAssembly.compile(trappingPort("feed", { trapAfterFirst: "solve_chart" }))
  const one = await loadEngine(solving, { renews: true }), other = await loadEngine(solving, { renews: true })
  assert.equal(one.call("solve_chart"), "{}")
  assert.throws(() => other.call("solve_chart"), stopped)
  assert.throws(() => other.call("solve_chart"), stopped)
  assert.equal(one.call("solve_chart"), "{}")
  // That fresh instance is shared in turn: its second solve stops it for the chart that asked.
  const late = await loadEngine(solving, { renews: true })
  assert.throws(() => late.call("solve_chart"), stopped)
  assert.equal(one.call("solve_chart"), "{}")

  // A furniture view opens again where it was and carries on.
  const hosted = { ...stopped, name: "HostError" }
  const furniture = await WebAssembly.compile(trappingPort("view", { traps: ["frame_restyle"],
    constants: { view_abi: 2, frame_open: 0, frame_present: 0, frame_sizes: 0, frame_close: 0 } }))
  const kept = await loadFramePresentation(furniture), lost = await loadFramePresentation(furniture)
  assert.deepEqual(kept.open({ chart: "bar" }), {})
  assert.deepEqual(lost.open({ chart: "bar" }), {})
  assert.throws(() => lost.restyle({ theme: "dark" }), hosted)
  assert.throws(() => lost.sizes({ plot: { width: 10, height: 10 } }), hosted)
  assert.deepEqual(kept.sizes({ plot: { width: 10, height: 10 } }), {})
  assert.deepEqual(kept.present({ axes: [] }), {})
  kept.dispose()
  assert.throws(() => kept.present({ axes: [] }), /disposed/)
})

test("the self-contained solvers report a stopped engine once and do not enter it again", async () => {
  const { createAxisSolver } = await import("../../axis-labels/solver.mjs")
  const { initSolver } = await import("../../../examples/network-author/solver.mjs")
  const stopped = { code: "engineFault", message: /engine stopped and cannot continue: / }
  const same = solve => {
    let first
    assert.throws(() => solve({}), error => { first = error; return true })
    assert.throws(() => solve({}), error => error === first)
    return first
  }
  const axis = await createAxisSolver(trappingEngine({ traps: ["axis_solve"], constants: {
    static_abi_version: 2, axis_input: INPUT_OFFSET, static_output_ptr: REPLY_OFFSET, static_output_len: 2 } }))
  assert.throws(() => { throw same(axis) }, stopped)
  const network = await initSolver(trappingPort("network", { version: "network_abi_version", traps: ["network_render"] }))
  assert.throws(() => { throw same(network) }, stopped)
})

test("a chart with no brush opens none, and never needs the code that draws one", async () => {
  const { loadBrushes, requestBrushes } = await import("../dist/core/furniture-request.js")
  const told = []
  const none = requestBrushes({}, {}, {}, () => { throw Error("a chart with no brush is asked for no ground") }, (...heard) => told.push(heard))
  assert.equal(none.size, 0)
  assert.equal(none.brushed(), null)
  assert.deepEqual(none.regions(), [])
  none.set(null)
  none.set({})
  assert.throws(() => none.set([]), /Expected what to brush as an object, or null/)
  assert.throws(() => none.set({ x: [1, 2] }), /This chart has no brush on x/)
  none.dispose()
  assert.deepEqual(told, [])
  // A request that asks for a brush is opened once its mount has waited for that code.
  const asked = { x: {} }, open = () => requestBrushes(asked, {}, {}, () => undefined, () => {})
  assert.throws(open, /Await loadBrushes/)
  await loadBrushes({})
  assert.throws(open, /Await loadBrushes/)
  await loadBrushes(asked)
  assert.throws(open, /This chart has no numeric axis to brush/)
})

test("a request's title, axes and legend are read the same on every mount", async () => {
  const { numericExtent, readAxes, readLegend, readTitle } = await import("../dist/core/furniture-request.js")
  // A title is text, or text that names the chart without being drawn.
  assert.deepEqual(readTitle(undefined, "Chart"), { text: "Chart", draw: true })
  assert.deepEqual(readTitle("Orders"), { text: "Orders", draw: true })
  assert.deepEqual(readTitle({ text: "Orders", draw: false }), { text: "Orders", draw: false })
  assert.deepEqual(readTitle({ draw: false }, "Chart"), { text: "Chart", draw: false })
  assert.throws(() => readTitle({ text: 3 }), /title.text to be text/)
  assert.throws(() => readTitle({ label: "Orders" }), /Unknown title option label/)
  assert.throws(() => readTitle(null), /title to be text or \{ text, draw \}/)

  // A legend is drawn or not, and an object says what a reader can do with it.
  assert.deepEqual(readLegend(undefined), { shown: undefined })
  assert.deepEqual(readLegend(false), { shown: false })
  assert.deepEqual(readLegend({}), { shown: true, interaction: undefined })
  assert.deepEqual(readLegend({ interaction: "filter" }), { shown: true, interaction: "filter" })
  assert.deepEqual(readLegend({ interaction: "filter", draw: false }), { shown: false, interaction: "filter" })
  assert.throws(() => readLegend({ interaction: "isolate" }), /legend.interaction as highlight or filter/)
  assert.throws(() => readLegend({ draw: "no" }), /legend.draw to be a boolean/)
  assert.throws(() => readLegend({ position: "top" }), /Unknown legend option position/)
  assert.throws(() => readLegend("filter"), /legend to be a boolean or \{ interaction, draw \}/)

  // Every axis is drawn unless the request says not, and each says what it asks for in one object.
  const all = { x: true, y: true, y2: true, labels: {}, ticks: {}, extents: {}, brushes: {} }
  assert.deepEqual(readAxes(undefined), all)
  assert.deepEqual(readAxes(true), all)
  assert.deepEqual(readAxes(false), { ...all, x: false, y: false, y2: false })
  assert.deepEqual(readAxes({ x: false }), { ...all, x: false })
  assert.deepEqual(readAxes({
    x: { label: "Week", ticks: 5, extent: [0, 12], brush: true },
    y: { label: "Units", draw: false, brush: { step: 2, largeStep: 10, snap: true, minSpan: 4, extent: [2, 8] } },
    y2: { label: "Rate", ticks: [0, 0.5, 1] }
  }), {
    // The right-hand axis is never drawn without the left one.
    x: true, y: false, y2: false,
    labels: { x: "Week", y: "Units", y2: "Rate" },
    ticks: { x: 5, y2: [0, 0.5, 1] },
    extents: { x: [0, 12] },
    brushes: { x: {}, y: { step: 2, largeStep: 10, snap: true, minSpan: 4, extent: [2, 8] } }
  })
  assert.deepEqual(readAxes({ x: { brush: false } }).brushes, {})
  assert.deepEqual(numericExtent([0, 12], "x"), [0, 12])
  assert.equal(numericExtent(undefined, "x"), undefined)
  for (const [axes, refusal] of [
    [{ z: true }, /Unknown axes option z/],
    [{ x: { title: "Week" } }, /Unknown axes.x option title/],
    [{ x: "Week" }, /axes.x to be a boolean or \{ label, ticks, extent, brush, draw \}/],
    [{ x: { label: 3 } }, /axes.x.label to be a string/],
    [{ x: { draw: 1 } }, /axes.x.draw to be a boolean/],
    [{ x: { ticks: 0 } }, /axes.x.ticks to be a count from 1 or a list of numbers/],
    [{ x: { ticks: [] } }, /axes.x.ticks to list finite numbers/],
    [{ x: { ticks: 257 } }, /axes.x.ticks to ask for at most 256/],
    [{ x: { extent: 12 } }, /axes.x.extent to be a list/],
    [{ y: { brush: "x" } }, /axes.y.brush to be a boolean or \{ step, largeStep, snap, minSpan, extent \}/],
    [{ y: { brush: { label: "Units" } } }, /Unknown axes.y.brush option label/],
    [{ y: { brush: { step: 0 } } }, /axes.y.brush.step above zero/],
    [{ y: { brush: { minSpan: -1 } } }, /axes.y.brush.minSpan of zero or more/],
    [{ y: { brush: { snap: "bins" } } }, /axes.y.brush.snap to be a boolean/],
    [{ y: { brush: { extent: [8, 2] } } }, /axes.y.brush.extent as two numbers, the smaller first/],
    ["xy", /axes to be a boolean or \{ x, y, y2 \}/]
  ]) assert.throws(() => readAxes(axes), refusal)
  assert.throws(() => numericExtent(["a", "b"], "x"), /axes.x.extent to be two finite numbers/)
})

test("a refused restore never exposes a partial owner or strands its fresh handle", async () => {
  const { seatEngine: layoutSeat } = await import("../../layout-feed/engine.mjs")
  for (const seat of [(module, options) => seatEngine(module, "test", options), layoutSeat]) {
    const module = await WebAssembly.compile(trappingEngine({ constants: { engine_close: 0 } }))
    const lane = "engine_close"
    const neighbor = await seat(module, { lane })
    let restores = 0, reads = 0
    const chart = await seat(module, { lane, restore() { restores++; throw Error("refused replay") } })
    assert.throws(() => neighbor.enter(() => { throw new WebAssembly.RuntimeError("trap") }), { code: "engineFault" })
    const fresh = await seat(module, { lane })
    const handle = owner => owner.enter((_, id) => id)
    assert.equal(handle(fresh), 0)
    const read = () => chart.enter(() => reads++)
    assert.throws(read, { code: "engineFault", message: /refused replay/ })
    assert.throws(read, { code: "engineFault", message: /refused replay/ })
    assert.deepEqual([restores, reads], [1, 0])
    const replacement = await seat(module, { lane })
    assert.deepEqual([handle(fresh), handle(replacement)], [0, 1])
    for (const owner of [chart, neighbor, replacement, fresh]) owner.leave()
  }
})

test("charts of one module take places in one instance, and a stop reaches only those that kept state in it", async () => {
  const module = await WebAssembly.compile(trappingEngine({ traps: ["engine_break"], constants: { engine_close: 0 } }))
  const at = seat => seat.enter((instance, handle) => [instance, handle])
  const restored = []
  const kept = seatEngine(module, "test", { lane: "engine_close" })
  const beside = seatEngine(module, "test", { lane: "engine_close" })
  const renewing = seatEngine(module, "test", { lane: "engine_close", restore: (_, handle) => restored.push(handle) })
  const plain = seatEngine(module, "test")
  const [instance] = at(kept)
  assert.deepEqual([kept, beside, renewing, plain].map(seat => at(seat)[1]), [0, 1, 2, 0])
  assert.ok([beside, renewing, plain].every(seat => at(seat)[0] === instance))
  // A place given back is the next one taken, and a chart that left says so.
  beside.leave()
  beside.leave()
  assert.throws(() => beside.enter(() => 0), { name: "InvalidStateError", message: "The test was disposed" })
  const next = seatEngine(module, "test", { lane: "engine_close" })
  assert.equal(at(next)[1], 1)
  // A refusal is not a stop: the engine and every place in it are as they were.
  assert.throws(() => kept.enter(() => { throw new HostError({ error: "refused" }) }), { code: "refused" })
  assert.equal(at(kept)[0], instance)
  assert.equal(engineFault(new Error("not a trap"), "test"), undefined)

  let fault
  assert.throws(() => kept.enter(current => current.exports.engine_break()), error => {
    fault = error
    return error instanceof HostError && error.code === "engineFault" && error.message.startsWith("The test engine stopped and cannot continue: ")
  })
  assert.throws(() => kept.enter(() => 0), error => error === fault)
  // The chart beside it kept state in the instance that stopped.
  assert.throws(() => next.enter(() => 0), { code: "engineFault", message: /another chart stopped the engine they shared/ })
  // A chart that can put its state back does so once, in a fresh instance. One that keeps nothing joins it there.
  const [fresh, handle] = at(renewing)
  assert.notEqual(fresh, instance)
  assert.deepEqual([handle, restored], [0, [0]])
  assert.deepEqual(at(renewing), [fresh, 0])
  assert.deepEqual(restored, [0])
  assert.deepEqual(at(plain), [fresh, 0])
  // A chart mounted afterwards is seated beside them, and letting go is safe in every state.
  assert.deepEqual(at(seatEngine(module, "test", { lane: "engine_close" })), [fresh, 1])
  for (const seat of [kept, next, renewing, plain]) seat.leave()

  // A module that keeps a single chart cannot seat one that keeps state. It can still serve one that keeps none.
  const single = await WebAssembly.compile(trappingEngine({ constants: { engine_open: 0 } }))
  assert.throws(() => seatEngine(single, "test", { lane: "engine_close" }), { code: "incompatibleWasm" })
  assert.equal(seatEngine(single, "test").enter(current => current.exports.engine_open()), 0)
})

test("linked groups share one record index instance, and a group whose index went with it is indexed again", async () => {
  const module = await WebAssembly.compile(trappingPort("static", { traps: ["stop"], constants: { static_abi_version: 2,
    static_index_members: 0, static_trace_members: 0, static_plan_filter: 0, static_interaction: 0, static_index_close: 0 } }))
  // Watch the instances made and the indexes built in them, and stop one on request.
  const { Instance } = WebAssembly
  const instances = []
  let stopping = false
  WebAssembly.Instance = class {
    constructor(compiled) {
      const actual = new Instance(compiled).exports
      const calls = []
      instances.push(calls)
      this.exports = { ...actual,
        static_index_members(handle) { calls.push("index " + handle); return stopping ? actual.stop() : actual.static_index_members(handle) },
        static_index_close(handle) { calls.push("close " + handle); return actual.static_index_close(handle) } }
    }
  }
  try {
    const frame = revision => ({ generation: 0, sourceRevision: revision, marks: [{ id: "mark", members: ["a", "b"] }] })
    const first = recordIndex("orders", module), second = recordIndex("returns", module)
    first.publish(frame(0))
    second.publish(frame(0))
    assert.deepEqual(instances, [["index 0", "index 1"]])
    // Another group's call stops the instance they share.
    stopping = true
    assert.throws(() => second.publish(frame(1)), { code: "engineFault" })
    stopping = false
    assert.throws(() => second.publish(frame(2)), { code: "engineFault" })
    // The first group's rows are indexed again in a fresh instance before its next question.
    first.publish(frame(1))
    assert.deepEqual(instances, [["index 0", "index 1", "index 1"], ["index 0", "index 0"]])
    // A group made afterwards sits beside it, and disposing a group gives its place to the next.
    const third = recordIndex("refunds", module)
    third.publish(frame(0))
    third.dispose()
    third.dispose()
    assert.throws(() => third.publish(frame(1)), { name: "InvalidStateError" })
    recordIndex("exchanges", module).publish(frame(0))
    assert.deepEqual(instances[1], ["index 0", "index 0", "index 1", "close 1", "index 1"])
    second.dispose()
    first.dispose()
    assert.equal(instances.length, 2)
  } finally {
    WebAssembly.Instance = Instance
  }

  // A module that keeps a single index, or lacks one of the four index operations, is refused.
  const single = await WebAssembly.compile(trappingPort("static", { constants: { static_abi_version: 2,
    static_index_members: 0, static_trace_members: 0, static_plan_filter: 0, static_interaction: 0 } }))
  assert.throws(() => recordIndex("orders", single), { code: "incompatibleWasm" })
  const partial = await WebAssembly.compile(trappingPort("static", { constants: { static_abi_version: 2,
    static_index_members: 0, static_index_close: 0 } }))
  assert.throws(() => recordIndex("orders", partial), { code: "incompatibleWasm" })
})

test("an explicit record mapping can explain a collapsed zero but cannot populate a fill", () => {
  const zero = { cells: ["Gift", 0], shape: { kind: "rect", width: 12, height: 0 } }
  assert.equal(isContributorReading(zero), false)
  assert.equal(isContributorReading(zero, true), true)
  assert.equal(isContributorReading({ shape: zero.shape }, true), false)
  assert.equal(isContributorReading({ ...zero, cells: ["Gift", null] }, true), false)
  assert.equal(isContributorReading({ ...zero, details: { barTrace: { inputs: [] } } }, true), false)
  assert.equal(isContributorReading({ ...zero, shape: { kind: "point", radius: 0 } }, true), false)
})
