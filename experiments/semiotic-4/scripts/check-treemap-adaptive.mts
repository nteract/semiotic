// Run after release builds. Stdout is JSONL for the independent math-lab replay.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { frame, type Request } from "../graduation/fixtures.mts"
import { checkSelection, hierarchyFrame, measureHierarchy } from "../graduation/treemap-family.mts"
import { wasm } from "../graduation/wasm.mts"

const native = process.argv[2] ?? "target/release/semiotic4-network"
const moduleDir = process.argv[3] ?? "target/wasm32-unknown-unknown/release/examples"
const prepare = wasm(moduleDir, "treemap")
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"))
const Ajv = createRequire(import.meta.url)("ajv")
const validate = new Ajv({ strict: false }).compile(json("contracts/network-author.schema.json"))
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex")

function run(input: Request, frozen?: string) {
  assert.ok(validate(input), JSON.stringify(validate.errors))
  const request = JSON.stringify(input)
  const bytes = execFileSync(native, ["author"], { input: request, maxBuffer: 16 * 1024 * 1024 })
  const call = prepare(input)
  const output = call() as Buffer
  assert.deepEqual(output, bytes.subarray(0, -1))
  assert.deepEqual(call(), output)
  if (frozen) assert.equal(hash(output), frozen)
  const report = JSON.parse(output.toString())
  if (input.tiling) {
    checkSelection(report)
    const { gap, deficit } = measureHierarchy(input, report, input.tiling.viewport)
    console.log(JSON.stringify({ request, output: output.toString(), sha256: hash(output), gap, deficit }))
  } else assert.ok(!("tilingReport" in report))
  return report
}

// Frozen from bde4a0182. The six/seven-leaf focused profile stays independent.
const controls = [
  [
    "6b8b23f8e33f8454c357cbbff6ef684ce46d4af278592c1e325918fa900533bd",
    "60b36ab2a523249870af92cc999717ba009e3c83fb55cead0f15d9fe29255412"
  ],
  [
    "25dd17ef545e796f365d38193f0d81e5f714b37e5bd0cab7efa4943127a8682f",
    "9bd58418b484a29ec2b2f2485b8222738b013a0372575f7b35f64975bea75458"
  ]
]
for (const expanded of [false, true]) {
  const [family, focused] = controls[Number(expanded)]
  const legacy = hierarchyFrame(expanded, false)
  const report = run(legacy, family)
  const adaptive = hierarchyFrame(expanded, true)
  const { tiling, ...same } = adaptive
  assert.deepEqual(same, legacy)
  const before = measureHierarchy(legacy, report)
  assert.equal(before.points.size, expanded ? 7 : 6)
  const scene = report.candidates[report.ranking.selected].scene
  scene.nodes[1].value++
  assert.throws(() => measureHierarchy(legacy, report), /wrong mass/)
  run(frame("treemap", expanded), focused)
  run(adaptive)
}

const ordinary = json("fixtures/network-author/families.json").find(
  (example: Request) => example.id === "treemap"
)
run(ordinary.input, "5fcc87cd3667d0096d52cb5f7f1ff1fef83c33c3dce5ae608d6a7b8abebcad30")

const pair = json("fixtures/network/treemap-adaptive.json")
const room = run(pair)
pair.intent.priorities.reverse()
const parts = run(pair)
const digest = (r: Request) => hash(JSON.stringify(r.candidates))
assert.equal(digest(room), digest(parts))
assert.equal(digest(room), "5631d7264551d196e01c511f4544f66b236beb1e510af49a34807d2e54920ffe")
assert.equal(room.ranking.selected, 2)
assert.equal(parts.ranking.selected, 5)
console.error("Eight-candidate pool SHA-256", digest(room))
for (const tiling of [
  { mode: "adaptive", searchBudget: 33 },
  { mode: "adaptive", viewport: { width: 0, height: 1 } },
  { mode: "adaptive", order: "binary" },
  { mode: "adaptive", continuity: "prefer" }
]) {
  assert.equal(validate({ ...pair, tiling }), false)
  assert.throws(prepare({ ...pair, tiling }))
}
assert.equal(validate({ ...pair, kind: "tree" }), false)
run({ ...pair, goals: {} })
run({ ...pair, tiling: { mode: "adaptive", order: "strips", viewport: { width: 320, height: 640 } } })
run({ ...pair, tiling: { mode: "adaptive", searchBudget: 0 } })
const portfolio = json("fixtures/network/treemap-optimal.json")
const exact = run(portfolio, "098f5608abd6a3ac3a9ccced53cf01b5cd187a77c78c971612c7cdb85cbd71d7")
assert.deepEqual(exact.lowerBound, { numerator: "27", denominator: "8" })
assert.deepEqual(exact.upperBound, exact.lowerBound)
run({ ...pair, nodes: portfolio.nodes, tiling: { mode: "adaptive" } })
for (const weights of [
  [56, 56, 56, 56, 1],
  [1, 999997, 1, 1000000, 332],
  [1, 1, 1, 1000000, 1000000],
  [1000000, 1, 1, 1000000, 1],
  Array(42).fill(1),
  Array(49).fill(1),
  Array(63).fill(1000000)
]) {
  const nodes = [{ id: "root" }, ...weights.map((value, i) => ({ id: String(i), parent: "root", value }))]
  const result = run({
    kind: "treemap",
    nodes,
    tiling: { mode: "adaptive", searchBudget: 4, viewport: { width: 455, height: 470 } }
  })
  if (weights.length === 5 && weights[0] === 1_000_000) {
    assert.equal(result.tilingReport.fallback, true)
    assert.equal(result.tilingReport.rejections.filter((r: Request) => r.reason === "bracket").length, 4)
  }
  if (weights[1] === 999997) {
    assert.deepEqual(result.tilingReport.rejections.find((r: Request) => r.plan === "Windmill 0/1/0"),
      { plan: "Windmill 0/1/0", reason: "invalid grid extent" })
  }
}

const deep = Array.from({ length: 59 }, (_, i) => ({ id: "b" + i, ...(i && { parent: "b" + (i - 1) }) }))
run({
  kind: "treemap",
  nodes: [...deep, ...pair.nodes.slice(1).map((n: Request) => ({ ...n, parent: "b58" }))],
  tiling: { mode: "adaptive", viewport: { width: 1, height: 4096 }, searchBudget: 32 }
})
