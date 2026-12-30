import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { initSolver } from "../examples/network-author/solver.mjs"

const [native, wasm] = process.argv.slice(2)
if (!native || !wasm)
  throw Error("Usage: node scripts/check-network-author-api.mjs NATIVE WASM")
const require = createRequire(import.meta.url)
const validate = new (require("ajv"))({
  strict: false,
  allErrors: true
}).compile(JSON.parse(readFileSync("contracts/network-author.schema.json")))
const solve = await initSolver(readFileSync(wasm))
const nativeSolve = (input) =>
  JSON.parse(
    execFileSync(resolve(native), ["author"], {
      input: JSON.stringify(input),
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024
    })
  )
// The short side branch has two columns of slack. Explicit layers lock
// authors to their columns, so combining them with alignment is ambiguous.
const branch = { kind: "sankey", nodes: ["a","b","c","d","e","f"].map(id => ({ id })),
  edges: ["ab","bc","cd","ef"].map(id => ({ id, source: id[0], target: id[1], value: 3 })) }
for (const [nodeAlign, expected] of Object.entries({ left: [0,1], center: [1,2], right: [2,3], justify: [0,3] })) {
  const request = { ...branch, nodeAlign }
  assert.ok(validate(request))
  const result = solve(request)
  const scene = result.candidates[result.ranking.selected].scene
  assert.deepEqual(scene, nativeSolve(request).candidates[result.ranking.selected].scene)
  const x = id => scene.nodes.find(node => node.id === id).left
  assert.deepEqual([x("e"), x("f")], expected.map(i => x("abcd"[i])))
}
for (const request of [{ ...branch, nodeAlign: "middle" }, { ...branch, kind: "dag", nodeAlign: "left" },
  { ...branch, nodeAlign: "right", nodes: branch.nodes.map((n, layer) => ({ ...n, layer })) }]) {
  assert.equal(validate(request), false)
  assert.throws(() => solve(request))
}
const folder = "fixtures/network-author/"
const examples = readdirSync(folder)
  .filter((n) => n.endsWith(".json"))
  .flatMap((n) => JSON.parse(readFileSync(folder + n)))
let settings = 0
for (const example of examples) {
  const base = nativeSolve(example.input)
  const names = Object.keys(base.measures)
  const mixed = Object.fromEntries(
    names.map((name, i) => [name, (i * 31 + 7) % 101])
  )
  for (const goals of [
    undefined,
    {},
    mixed,
    { [names[0]]: true },
    { [names[0]]: 100 }
  ]) {
    const input = {
      ...example.input,
      ...(goals === undefined ? {} : { goals })
    }
    assert.ok(
      validate(input),
      example.id + " " + JSON.stringify(validate.errors)
    )
    const browser = solve(input),
      rust = nativeSolve(input)
    assert.deepEqual(
      browser.ranking,
      rust.ranking,
      example.id + " native/WASM weighted rank"
    )
    assert.deepEqual(
      browser.candidates.map((c) => c.metrics),
      rust.candidates.map((c) => c.metrics),
      example.id + " native/WASM measures"
    )
    for (const [j, c] of browser.candidates.entries()) {
      const ref = rust.candidates[j]
      assert.deepEqual(c.order, ref.order)
      assert.deepEqual(c.routing, ref.routing)
      if (c.scene) {
        assert.deepEqual(
          c.scene.nodes.map((n) => n.id),
          ref.scene.nodes.map((n) => n.id)
        )
        assert.deepEqual(
          c.scene.edges.map((e) => [e.id, e.part, e.value]),
          ref.scene.edges.map((e) => [e.id, e.part, e.value])
        )
      }
    }
    if (goals && !Object.keys(goals).length)
      assert.equal(browser.ranking.selected, 0)
    settings++
  }
  assert.deepEqual(
    solve({ ...example.input, goals: { [names[0]]: true } }),
    solve({ ...example.input, goals: { [names[0]]: 100 } })
  )
}
const flow = examples.find((e) => e.input.kind === "process").input
const branchNodes = JSON.parse(readFileSync("fixtures/frames/branch-layouts.json")).uneven
for (const kind of ["tree", "cluster"]) {
  for (const branchPlacement of ["shortest-horizontal", "centered"]) {
    const input = { kind, nodes: branchNodes, branchPlacement }
    assert.ok(validate(input), JSON.stringify(validate.errors))
    const result = solve(input)
    assert.deepEqual(result, nativeSolve(input))
    for (const { scene } of result.candidates) {
      const receipt = scene.branchPlacement
      assert.equal(receipt.policy, branchPlacement)
      assert.equal(receipt.horizontalTravel,
        branchPlacement === "centered" ? receipt.midpointTravel : receipt.lowerBound)
    }
  }
}
for (const [kind, branchPlacement] of [["radial", "centered"], ["tree", null], ["tree-optimal", "centered"]]) {
  const input = { kind, nodes: [{ id: "root" }], branchPlacement }
  assert.equal(validate(input), false)
  assert.throws(() => solve(input))
}
for (const orientation of ["horizontal", "radial"]) {
  const input = { kind: "cluster", nodes: branchNodes, orientation, edgeStyle: "curve" }
  assert.ok(validate(input), JSON.stringify(validate.errors))
  const result = solve(input)
  assert.deepEqual(result, nativeSolve(input))
  for (const { scene } of result.candidates) {
    assert.equal(scene.branchPlacement.coordinateSpace, "vertical-before-projection")
    assert.ok(scene.edges.every(edge => edge.path.includes(" C")))
    const root = scene.nodes.find(node => !node.parent)
    const leaves = scene.nodes.filter(node => !scene.nodes.some(child => child.parent === node.id))
    if (orientation === "horizontal") {
      assert.ok(root.x < leaves[0].x)
      assert.equal(new Set(leaves.map(leaf => leaf.x)).size, 1)
    } else {
      assert.deepEqual([root.x, root.y], [300, 200])
      assert.equal(new Set(leaves.map(leaf => [leaf.x, leaf.y].join())).size, leaves.length)
      for (const leaf of leaves) assert.ok(Math.abs(Math.hypot(leaf.x - 300, leaf.y - 200) - 172) < 0.001)
    }
  }
}
const band = { ...examples.find(e => e.input.kind === "chord").input, padAngle: 0.09, groupWidth: 32 }
assert.ok(validate(band), JSON.stringify(validate.errors))
const chord = solve(band)
assert.deepEqual(chord, nativeSolve(band))
for (const { scene } of chord.candidates) {
  const arcs = scene.nodes.filter(node => node.shape === "arc")
  assert.ok(arcs.length > 0)
  const occupied = arcs.reduce((sum, arc) => sum + arc.endAngle - arc.startAngle, 0)
  assert.ok(Math.abs(occupied + scene.nodes.length * band.padAngle - 2 * Math.PI) < 1e-8)
  for (const arc of arcs) assert.match(arc.path, /A133,133 /)
  for (const ribbon of scene.edges) assert.match(ribbon.path, /A133,133 /)
}
assert.throws(() => solve({ ...band, padAngle: 2 * Math.PI / band.nodes.length }))
for (const input of [{ ...band, groupWidth: 165 }, { ...band, padAngle: -0.1 }, { ...band, orientation: "vertical" },
  { kind: "tree", nodes: branchNodes, padAngle: 0.1 }, { kind: "tree", nodes: branchNodes, edgeStyle: "bundle" }]) {
  assert.equal(validate(input), false)
  assert.throws(() => solve(input))
}
const dispatch = JSON.parse(readFileSync("fixtures/frames/port-layout.json"))
for (const kind of ["sankey", "circular", "sankey-optimal", "circular-optimal"]) {
  const input = kind.endsWith("-optimal")
    ? { kind, nodes: dispatch.nodes, edges: dispatch.edges, includeScene: true }
    : { ...dispatch, kind }
  const result = solve(input)
  const nativeResult = nativeSolve(input)
  const drawing = result.candidates?.[0].scene ?? result.authoredScene
  const nativeDrawing = nativeResult.candidates?.[0].scene ?? nativeResult.authoredScene
  assert.deepEqual(drawing.portPlacement, nativeDrawing.portPlacement)
  assert.equal(drawing.portPlacement.quality.inputOrderCrossings, 6)
  assert.equal(drawing.portPlacement.quality.minimumCrossings, 0)
  assert.deepEqual(drawing.edges, nativeDrawing.edges)
}
for (const goals of [
  { avoidCrossings: -1 },
  { avoidCrossings: 2.3 },
  { avoidCrossings: "high" },
  { balanceShapes: true },
  { unknown: true }
]) {
  assert.equal(validate({ ...flow, goals }), false)
  assert.throws(() => solve({ ...flow, goals }))
}
console.log(
  `Validated the author schema, native/WASM rankings and identity for ${settings} settings across ${examples.length} examples.`
)
