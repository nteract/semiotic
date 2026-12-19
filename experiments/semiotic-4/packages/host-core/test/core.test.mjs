// The parts of the host core that need no document. Run after a build:
// the tests read the compiled modules a host vendors, not the sources.
import assert from "node:assert/strict"
import { test } from "node:test"
import { errorText, HostError } from "../dist/core/errors.js"
import { cursorIndex, navigationIntent, PAGE_STEP, pointerMoved } from "../dist/core/keyboard.js"
import { compileWasm, encodeJson, engineFault, guardEngine, packagedModule, readOutput, wasmPort, writeInput } from "../dist/core/loader.js"
import { INPUT_OFFSET, REPLY_OFFSET, trappingEngine, trappingPort } from "./trapping-engine.mjs"
import { ThemeError } from "../dist/core/theme.js"
import { observeSemanticPages } from "../dist/core/semantic.js"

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
  assert.deepEqual(initial, { generation: 0, sourceRevision: 0, presentationRevision: 0, hovered: null, hoverRun: null, focused: null, selected: null })
  assert.ok(Object.isFrozen(initial))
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
  store.dispose()
  assert.equal(store.update({ hovered: null, generation: 9 }), false)
  assert.throws(() => store.subscribe(() => {}), /disposed/)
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

test("a trap stops one engine for good and a refusal does not", () => {
  const { stop } = new WebAssembly.Instance(new WebAssembly.Module(trappingEngine({ traps: ["stop"] }))).exports
  let released = 0, entered = 0
  const guard = guardEngine("test", () => { released++ })
  assert.equal(guard(() => 7), 7)
  refusal("invalidInput", () => guard(() => { throw new HostError({ error: "invalidInput" }) }))
  assert.equal(guard(() => 8), 8)
  const stopped = error => error instanceof HostError && error.code === "engineFault" &&
    error.message.startsWith("The test engine stopped and cannot continue: ")
  assert.throws(() => guard(() => { entered++; return stop() }), stopped)
  // The second call is answered from the fault. The engine is not entered again.
  assert.throws(() => guard(() => { entered++; return 9 }), stopped)
  assert.deepEqual([entered, released], [1, 1])
  assert.equal(engineFault(new Error("not a trap"), "test"), undefined)
})

test("the layout hosts report a stopped engine and let go of it", async () => {
  const { loadEngine } = await import("../../layout-feed/engine.mjs")
  const { loadRectPresentation } = await import("../../layout-feed/rect-view.mjs")
  const { loadFramePresentation } = await import("../../layout-feed/frame-view.mjs")
  const stopped = { code: "engineFault", message: /engine stopped and cannot continue: / }
  const feed = await loadEngine(trappingPort("feed", { traps: ["feed_open"], constants: { feed_present: 0 } }))
  assert.equal(feed.call("feed_present"), "{}")
  assert.throws(() => feed.call("feed_open", new Uint8Array(4)), stopped)
  assert.throws(() => feed.call("feed_present"), stopped)
  feed.dispose()
  assert.throws(() => feed.call("feed_present"), stopped)

  const hosted = { ...stopped, name: "HostError" }
  const rect = await loadRectPresentation(trappingPort("view", { version: "view_abi", traps: ["view_open"], constants: { view_present: 0 } }))
  assert.deepEqual(rect.present(), {})
  assert.throws(() => rect.open({}, {}), hosted)
  assert.throws(() => rect.present(), hosted)

  const frame = await loadFramePresentation(trappingPort("view", { version: "view_abi", traps: ["frame_open"], constants: { frame_sizes: 0 } }))
  assert.deepEqual(frame.sizes({ plot: { width: 10, height: 10 } }), {})
  assert.throws(() => frame.open({ chart: "bar" }), hosted)
  assert.throws(() => frame.sizes({ plot: { width: 10, height: 10 } }), hosted)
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
    static_abi_version: 1, axis_input: INPUT_OFFSET, static_output_ptr: REPLY_OFFSET, static_output_len: 2 } }))
  assert.throws(() => { throw same(axis) }, stopped)
  const network = await initSolver(trappingPort("network", { version: "network_abi_version", traps: ["network_render"] }))
  assert.throws(() => { throw same(network) }, stopped)
})
