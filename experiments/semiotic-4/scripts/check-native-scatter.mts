import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareScatter } from "../packages/control-ts/scatter.mts"
import type { ScatterError, ScatterInputRow, ScatterPlot, ScatterScene } from "../packages/control-ts/scatter.mts"

type Marks = ScatterScene["marks"]
type Geometry = Pick<ScatterScene, "xDomain" | "yDomain" | "marks" | "omissions">
interface Fixture {
  name: string
  rows: ScatterInputRow[]
  expected: Geometry | ScatterError
}

const binary = process.argv[2] ? resolve(process.argv[2])
  : fileURLToPath(new URL("../target/debug/semiotic4-scatter", import.meta.url))
const fixturePath = new URL("../fixtures/scatter-coordinates.json", import.meta.url)
const fixtures: { version: number; plot: ScatterPlot; cases: Fixture[] } = JSON.parse(readFileSync(fixturePath, "utf8"))
const svgReader = fileURLToPath(new URL("./read-native-svg.py", import.meta.url))
assert.equal(fixtures.version, 1)
assert.ok(fixtures.cases.length > 0)

function invoke(mode: "scene" | "svg" | "snapshot-body", input: string) {
  const result = spawnSync(binary, [mode], { input, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
  if (result.error) throw result.error
  assert.equal(result.signal, null)
  return result
}

function rejectInput(mode: "scene" | "svg" | "snapshot-body", json: string, error: object, label: string) {
  const result = invoke(mode, json)
  assert.notEqual(result.status, 0, label)
  assert.equal(result.stdout, "", label)
  assert.deepEqual(JSON.parse(result.stderr), error, label)
}

function assertMarks(actual: Marks, expected: Marks, label: string) {
  assert.equal(actual.length, expected.length, label)
  for (const [index, mark] of actual.entries()) {
    assert.equal(mark.length, 3, label)
    assert.equal(mark[0], expected[index][0], label)
    for (const axis of [1, 2] as const) {
      assert.ok(Number.isFinite(mark[axis]), label)
      assert.ok(Math.abs(mark[axis] - expected[index][axis]) <= 1e-9, label)
    }
  }
}

function verifySvg(svg: string, marks: Marks, plot: ScatterPlot, revision: number, label: string) {
  const parsed = spawnSync("python3", [svgReader], { encoding: "utf8", input: svg })
  if (parsed.error) throw parsed.error
  assert.equal(parsed.status, 0, parsed.stderr)
  const document = JSON.parse(parsed.stdout) as {
    role: string; viewBox: number[]; revision: number; title: string; description: string; marks: Marks
  }
  assert.equal(document.role, "img", label)
  assert.deepEqual(document.viewBox, [0, 0, plot.width, plot.height], label)
  assert.equal(document.revision, revision, label)
  assert.ok(document.title.trim(), label)
  assert.ok(document.description.trim(), label)
  assertMarks(document.marks, marks, label)
}

for (const [index, fixture] of fixtures.cases.entries()) {
  const sourceRevision = index + 1
  const input = { version: 1, sourceRevision, plot: fixtures.plot, rows: fixture.rows }
  const json = JSON.stringify(input)
  const control = prepareScatter(fixture.rows, fixtures.plot, sourceRevision)
  if ("error" in fixture.expected) {
    assert.deepEqual(control, fixture.expected, fixture.name)
    for (const mode of ["scene", "svg", "snapshot-body"] as const) rejectInput(mode, json, fixture.expected, fixture.name)
    continue
  }
  assert.ok(!("error" in control), fixture.name)
  const rendered = invoke("scene", json)
  assert.equal(rendered.status, 0, rendered.stderr)
  const { version, marks, ...scene } = JSON.parse(rendered.stdout) as ScatterScene & { version: number }
  const { marks: controlMarks, ...controlScene } = control
  assert.equal(version, 1, fixture.name)
  assert.deepEqual(scene, controlScene, fixture.name)
  assert.equal(scene.sourceRevision, sourceRevision)
  assert.deepEqual(scene.plot, fixtures.plot)
  assert.deepEqual(scene.xDomain, fixture.expected.xDomain, fixture.name)
  assert.deepEqual(scene.yDomain, fixture.expected.yDomain, fixture.name)
  assert.deepEqual(scene.omissions, fixture.expected.omissions, fixture.name)
  assert.deepEqual(scene.rows, fixture.rows.map(({ id, x, y }) => ({
    id, x: x === 0 ? 0 : x ?? null, y: y === 0 ? 0 : y ?? null
  })), fixture.name)
  assertMarks(marks, controlMarks, fixture.name)
  assertMarks(marks, fixture.expected.marks, fixture.name)
  const projected = invoke("snapshot-body", json)
  assert.equal(projected.status, 0, projected.stderr)
  assert.deepEqual(JSON.parse(projected.stdout), {
    format: "semiotic-point-body/1",
    source: { kind: "native-scatter-v1", authority: "producer-asserted", revision: sourceRevision },
    layer: { clip: scene.plot, xDomain: scene.xDomain, yDomain: scene.yDomain, points: marks },
    semantics: { table: scene.rows, omissions: scene.omissions, navigation: marks.map(([id]) => id) }
  }, fixture.name)
  assert.equal(invoke("snapshot-body", json).stdout, projected.stdout)
  const artifact = invoke("svg", json)
  assert.equal(artifact.status, 0, artifact.stderr)
  verifySvg(artifact.stdout, fixture.expected.marks, fixtures.plot, sourceRevision, fixture.name)
}

const valid = { version: 1, sourceRevision: 0, plot: fixtures.plot, rows: [] }
rejectInput("snapshot-body", JSON.stringify({ version: 2 }), { error: "unsupportedMode" }, "producer snapshot only")
const maxRows = 50_000
const maxBytes = 4 * 1024 * 1024
const sizedRows = Array.from({ length: maxRows }, (_, id) => ({ id }))
const fullBody = invoke("snapshot-body", JSON.stringify({
  ...valid, sourceRevision: 0xffffffff, rows: sizedRows
}).padEnd(maxBytes))
assert.equal(fullBody.status, 0, fullBody.stderr)
const projectedLimit = JSON.parse(fullBody.stdout)
assert.equal(projectedLimit.source.revision, 0xffffffff)
assert.equal(projectedLimit.semantics.table.length, maxRows)
assert.equal(projectedLimit.semantics.omissions.length, maxRows)
assert.deepEqual(projectedLimit.semantics.navigation, [])
const atRowLimit = invoke("scene", JSON.stringify({ ...valid, rows: sizedRows }))
assert.equal(atRowLimit.status, 0, atRowLimit.stderr)
const limitScene = JSON.parse(atRowLimit.stdout) as ScatterScene
assert.equal(limitScene.rows.length, maxRows)
assert.equal(limitScene.omissions.length, maxRows)
assert.equal(limitScene.rows.at(-1)?.id, maxRows - 1)
assert.deepEqual(limitScene.marks, [])
const atByteLimit = invoke("scene", JSON.stringify(valid).padEnd(maxBytes))
assert.equal(atByteLimit.status, 0, atByteLimit.stderr)
assert.deepEqual(JSON.parse(atByteLimit.stdout).rows, [])

const invalidRequests: [string, string, object][] = [
  ["unknown version", JSON.stringify({ ...valid, version: 3 }), { error: "unsupportedVersion" }],
  ["positional version header", "[3]", { error: "invalidInput" }],
  ["positional plot", JSON.stringify({ ...valid, plot: [100, 80] }), { error: "invalidInput" }],
  ["positional row", JSON.stringify({ ...valid, rows: [[7, 1, 2]] }), { error: "invalidInput" }],
  ["unknown wire field", JSON.stringify({ ...valid, extensions: [] }), { error: "invalidInput" }],
  ["unknown plot field", JSON.stringify({ ...valid, plot: { ...fixtures.plot, margin: 1 } }), { error: "invalidInput" }],
  ["unknown row field", JSON.stringify({ ...valid, rows: [{ id: 1, extra: 0 }] }), { error: "invalidInput" }],
  ["invalid plot dimensions", JSON.stringify({ ...valid, plot: { width: 0, height: 1 } }), { error: "invalidPlot" }],
  ["object coordinate", JSON.stringify({ ...valid, rows: [{ id: 3, x: { "$serde_json::private::Number": "2" } }] }),
    { error: "invalidCoordinate", id: 3, field: "x" }],
  ["object plot dimension", JSON.stringify({ ...valid, plot: { width: { "$serde_json::private::Number": "10" }, height: 10 } }),
    { error: "invalidPlot" }],
  ["duplicate source identity", JSON.stringify({ ...valid, rows: [{ id: 7 }, { id: 7 }] }), { error: "duplicateId", id: 7 }],
  ["malformed JSON", "[", { error: "invalidInput" }],
  ["binary64 overflow", '{"version":1,"sourceRevision":0,"plot":{"width":10,"height":20},"rows":[{"id":24,"x":1e400,"y":2}]}',
    { error: "invalidCoordinate", id: 24, field: "x" }],
  ["row limit", JSON.stringify({ ...valid, rows: [...sizedRows, { id: maxRows }] }), { error: "tooManyRows" }],
  ["byte limit", JSON.stringify(valid).padEnd(maxBytes + 1), { error: "inputTooLarge" }]
]
for (const [label, json, error] of invalidRequests) {
  for (const mode of ["scene", "svg", "snapshot-body"] as const) rejectInput(mode, json, error, label)
}
console.log(`Verified ${fixtures.cases.length} native scatter fixtures against the TypeScript control and ${invalidRequests.length} wire rejections.`)
