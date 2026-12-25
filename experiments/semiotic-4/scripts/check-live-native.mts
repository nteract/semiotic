import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { AuthoredLiveScatter } from "../packages/control-ts/authored-live.mts"
import type { AuthoredReceipt, AuthoredSnapshot } from "../packages/control-ts/authored-live.mts"
import { preparePresentation } from "../packages/control-ts/chart.mts"
import type { ChartWords } from "../packages/control-ts/chart.mts"
import type { ScatterPlot } from "../packages/control-ts/scatter.mts"

interface Request extends ChartWords {
  version: 3
  capacity: number
  plot: ScatterPlot
  idType?: "string" | "u32"
  commands: unknown[]
}

function wireSnapshot(scene: AuthoredSnapshot, { title, axes, seriesLabel }: ChartWords = {}) {
  return { ...scene, version: 2, sceneRevision: scene.sourceRevision,
    presentation: preparePresentation(scene, scene.selected, { title, axes, seriesLabel }) }
}

type Snapshot = ReturnType<typeof wireSnapshot>
type TraceOutput = { version: number, initial: Snapshot, steps: { result: AuthoredReceipt, snapshot: Snapshot }[] }
type View = Omit<AuthoredSnapshot, "sourceRevision" | "capacity" | "selected" | "sourceMap"> &
  Partial<Pick<AuthoredSnapshot, "sourceMap">>
interface Oracle extends Omit<Request, "version" | "commands"> {
  name: string
  views: Record<string, View>
  steps: { command: unknown, result: AuthoredReceipt, revision: number, capacity: number,
    selected: number | null, view: string }[]
}

const binary = resolve(process.argv[2] ?? "target/debug/semiotic4-scatter")
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
function invoke(mode: string, input: unknown) {
  const run = spawnSync(binary, [mode], { input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8", maxBuffer: 20 * 1024 * 1024 })
  if (run.error) throw run.error
  return run
}
function output(mode: string, req: Request) {
  const run = invoke(mode, req)
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stderr, "")
  return JSON.parse(run.stdout)
}
function rejects(mode: string, input: unknown, error: object) {
  const run = invoke(mode, input)
  assert.equal(run.status, 1)
  assert.equal(run.stdout, "")
  assert.deepEqual(JSON.parse(run.stderr), error)
}
const base: Request = { version: 3, capacity: 4, plot: { width: 240, height: 160 }, commands: [] }

function compare(name: string, req: Request, oracle?: Oracle) {
  const actual: TraceOutput = output("trace", req)
  const engine = new AuthoredLiveScatter(req.capacity, req.plot, req.idType)
  let previous = actual.initial
  let firstError: AuthoredReceipt | undefined
  assert.equal(actual.version, 2, name)
  assert.deepEqual(previous, wireSnapshot(engine.snapshot(), req), name)
  assert.equal(actual.steps.length, req.commands.length, name)
  for (const [index, command] of req.commands.entries()) {
    const { result, snapshot } = actual.steps[index]
    const where = name + " step " + (index + 1)
    assert.deepEqual(result, engine.apply(command), where)
    assert.deepEqual(snapshot, wireSnapshot(engine.snapshot(), req), where)
    if (oracle) {
      const step = oracle.steps[index]
      const view = oracle.views[step.view]
      const { presentation, version, sceneRevision, ...state } = snapshot
      assert.deepEqual(result, step.result, where)
      assert.equal(version, 2, where)
      assert.equal(sceneRevision, step.revision, where)
      assert.deepEqual(state, { ...view, sourceRevision: step.revision, selected: step.selected,
        capacity: step.capacity, sourceMap: view.sourceMap ?? view.rows.map(r => [r.id, r.id]) }, where)
      assert.equal(presentation.evidence.drawn, view.marks.length, where)
    }
    if ("error" in result) {
      firstError ??= result
      assert.deepEqual(snapshot, previous, where + " mutated state on rejection")
    }
    previous = snapshot
  }
  if (firstError) {
    for (const mode of ["scene", "svg"]) rejects(mode, req, firstError)
  } else assert.deepEqual(output("scene", req), previous, name)
  return previous
}

const corpus: { version: number, traces: Oracle[] } = read("../fixtures/live-scatter-v1.json")
assert.equal(corpus.version, 1)
for (const trace of corpus.traces) {
  compare(trace.name, { version: 3, capacity: trace.capacity, plot: trace.plot, idType: trace.idType,
    commands: trace.steps.map(s => s.command) }, trace)
}
const example = compare("bike trips", read("../examples/live-scatter.json"))
assert.deepEqual(example.presentation.evidence, { retained: 7, drawn: 6, omitted: 1 })
assert.equal(example.sceneRevision, 5)
assert.equal(new Map(example.sourceMap).get(example.selected!), "trip-04")

// Interleave valid and rejected writes over many revision, identity and window transitions.
for (const idType of ["u32", "string"] as const) {
  let seed = 0x198c087
  function next(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 2 ** 32 * n)
  }
  const req: Request = { ...base, idType, commands: [] }
  const owner = new AuthoredLiveScatter(req.capacity, req.plot, idType)
  const id = () => idType === "u32" ? next(12) : "trip:" + next(12)
  const row = () => ({ id: id(), x: next(4) ? next(30) - 15 : null, y: next(21) - 10 })
  for (let i = 0; i < 180; i++) {
    const ops = [
      () => ({ op: "append", row: row() }), () => ({ op: "appendBatch", rows: [row(), row()] }),
      () => ({ op: "update", row: row() }), () => ({ op: "remove", id: id() }),
      () => ({ op: "select", id: next(4) ? id() : null }), () => ({ op: "setCapacity", capacity: next(7) }),
      () => ({ op: "resizeViewport", plot: { width: 40 + next(321), height: 20 + next(201) } }),
      () => ({ op: "replace", rows: [row(), row(), row()] }), () => ({ op: "clear" }), () => ({ op: "retainSelected" })
    ]
    const expectedRevision = owner.snapshot().sourceRevision + Number(next(7) === 0)
    const command = { ...ops[next(ops.length)](), expectedRevision }
    owner.apply(command)
    req.commands.push(command)
  }
  compare("seeded " + idType, req)
}

const clear = (expectedRevision: number) => ({ op: "clear", expectedRevision })
const positional = [
  ["clear", 0],
  { op: "append", expectedRevision: 0, row: [7, 1, 2] },
  { op: "update", expectedRevision: 1, row: [7, 1, 2] },
  { op: "appendBatch", expectedRevision: 0, rows: [{ id: 1 }, [7, 1, 2]] },
  { op: "replace", expectedRevision: 0, rows: [[7]] },
  { op: "resizeViewport", expectedRevision: 1, plot: [20, 20] }
]
const invalidInput = { error: "invalidInput" }
const positionalState = compare("object-only command, row and plot fields", { ...base, commands: [...positional, clear(0)] })
assert.equal(positionalState.sourceRevision, 1)
for (const mode of ["trace", "scene", "svg"]) {
  rejects(mode, [2], invalidInput)
  rejects(mode, { ...base, plot: [20, 20] }, invalidInput)
  rejects(mode, { ...base, idType: { u32: null } }, invalidInput)
  rejects(mode, { ...base, idType: { string: null } }, invalidInput)
}
rejects("trace", [1], invalidInput)
rejects("trace", read("../examples/scatter.json"), { error: "unsupportedMode" })
rejects("trace", { ...base, commands: Array(4097).fill(clear(0)) }, { error: "tooManyCommands" })
assert.equal(output("scene", { ...base, commands: Array.from({ length: 4096 }, (_, i) => clear(i)) }).sceneRevision, 4096)
rejects("scene", { ...base, capacity: 0 }, { error: "invalidCapacity" })
rejects("scene", { ...base, plot: { width: 0, height: 100 } }, { error: "invalidPlot" })
rejects("trace", { ...base, extra: true }, { error: "invalidInput" })
rejects("scene", { ...base, commands: [{ op: "retainSelected", expectedRevision: 7, id: null }] }, invalidInput)

const rows = Array.from({ length: 50000 }, (_, i) => ({ id: String(i) }))
const fill = { op: "replace", rows, expectedRevision: 0 }
// A name is held only while its record is in the window. An evicted one is
// no longer a record, and a new one is admitted before its revision is read.
const atLimit = { ...base, capacity: 1, idType: "string" as const, commands: [
  fill, { op: "select", id: "new", expectedRevision: 0 }, { op: "select", id: "0", expectedRevision: 1 },
  { op: "select", id: "49999", expectedRevision: 1 }
] }
assert.deepEqual((output("trace", atLimit) as TraceOutput).steps.map(s => s.result),
  [{ revision: 1 }, { error: "staleRevision" }, { error: "missingId", id: "0" }, { revision: 2 }])
compare("names past the window", atLimit)
rejects("trace", { ...atLimit, commands: [fill, { op: "append", row: { id: "49999" }, expectedRevision: 1 }] },
  { error: "tooManyRows" })
rejects("trace", { ...base, commands: [{ op: "replace", expectedRevision: 0, rows: Array(50001).fill({}) }] },
  { error: "tooManyRows" })
const draw = { op: "replace", expectedRevision: 0,
  rows: Array.from({ length: 1500 }, (_, id) => ({ id, x: id, y: id })) }
const repeated = Array.from({ length: 200 }, (_, i) => ({ op: "select", expectedRevision: i + 1, id: 0 }))
rejects("trace", { ...base, capacity: 1500, commands: [draw, ...repeated] }, { error: "outputTooLarge" })

const steps = corpus.traces.reduce((n, trace) => n + trace.steps.length, 0)
console.log(`Verified ${steps} fixture transitions, 360 seeded transitions, the example, atomic rejections and CLI limits.`)
