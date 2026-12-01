import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"

const [binaryPath, outputPath, ...flags] = process.argv.slice(2)
if (!binaryPath || !outputPath || flags.some((flag) => flag !== "--verify")) {
  throw Error(
    "Usage: node scripts/build-network-review.mjs RUST_BINARY OUTPUT_JSON [--verify]"
  )
}
const verify = flags.includes("--verify")
if (!verify && outputPath.endsWith("verified.gallery.json"))
  throw Error("The reviewed gallery requires --verify")
const binary = resolve(binaryPath)
const scratch = mkdtempSync(join(tmpdir(), "network-layout-review-"))
const require = createRequire(import.meta.url)
const wire = (obj) => JSON.stringify(obj) + "\n"
const sha = (data) => createHash("sha256").update(data).digest("hex")

function rust(request) {
  const raw = execFileSync(binary, { input: wire(request), encoding: "utf8" })
  const result = JSON.parse(raw)
  assert.equal(
    wire(result),
    raw,
    "The review must preserve the exact native result for proof replay"
  )
  return result
}

function prove(request, result, mutations) {
  const input = join(scratch, "request.json")
  const output = join(scratch, "result.json")
  writeFileSync(input, wire(request))
  writeFileSync(output, wire(result))
  const options = [
    "verification/network/check.py",
    input,
    output,
    "--cache",
    join(scratch, "model")
  ]
  if (mutations) options.push("--mutations")
  const proof = JSON.parse(
    execFileSync("python3", options, { encoding: "utf8" })
  )
  assert.equal(proof.requestSha256, sha(wire(request)))
  assert.equal(proof.resultSha256, sha(wire(result)))
  assert.equal(proof.status, "lean-verified")
  assert.equal(
    proof.scope,
    result.status === "exhaustive" ? "global-optimum" : "baseline-dominance"
  )
  assert.deepEqual(proof.order, result.optimized.order)
  assert.deepEqual(proof.score, result.optimized.score)
  return proof
}

// The current library owns the process paths and supplies a comparison ordering
// for each family. Loading this temporary bundle makes it a development-only dependency.
function bundleReference() {
  const path = join(scratch, "reference.cjs")
  require("esbuild").buildSync({
    entryPoints: ["scripts/network-process-reference.ts"],
    outfile: path,
    nodePaths: (process.env.NODE_PATH ?? "").split(delimiter).filter(Boolean),
    bundle: true,
    platform: "node",
    format: "cjs"
  })
  return require(path)
}

function orderedScore(request, order) {
  const nodes = new Map(request.nodes.map((node) => [node.id, node]))
  const natural = rust({
    ...request,
    nodes: order.flat().map((id) => nodes.get(id)),
    budget: 1
  }).authored
  assert.deepEqual(natural.order, order)
  return natural.score
}

function processComparison(api, request, result) {
  const view = api.processView(request)
  const score = orderedScore(request, view.order)
  function verifyView(candidate, measured) {
    assert.deepEqual(measured.order, candidate.order)
    assert.equal(measured.crossings, candidate.score.crossings)
    assert.equal(measured.span, candidate.score.span)
    for (const mark of [
      ...measured.geometry.nodes,
      ...measured.geometry.edges
    ]) {
      assert.ok(
        mark.d && !/NaN|Infinity/.test(mark.d),
        "Invalid released process mark " + mark.id
      )
    }
  }
  const reference = {
    label: "Semiotic process order",
    order: view.order,
    score,
    geometry: view.geometry
  }
  verifyView(reference, view)
  const geometry = {}
  for (const stage of ["authored", "local", "optimized"]) {
    const candidate = result[stage]
    const measured = api.processView(request, candidate.order[0])
    verifyView(candidate, measured)
    geometry[stage] = measured.geometry
  }
  return { reference, geometry }
}

// Four process lanes are small enough to compare every legal arrangement with
// the library's independent crossing and distance implementations.
function checkProcessPermutations(api, request) {
  function visit(ordered, remaining) {
    if (remaining.length) {
      for (const id of remaining)
        visit(
          [...ordered, id],
          remaining.filter((other) => other !== id)
        )
      return
    }
    const measured = api.processView(request, ordered)
    const native = orderedScore(request, [ordered])
    assert.equal(native.crossings, measured.crossings)
    assert.equal(native.span, measured.span)
  }
  visit(
    [],
    request.nodes.map((node) => node.id)
  )
}

function layeredComparison(api, request, result) {
  const draw = api
    .sankeyCircular()
    .extent([
      [0, 0],
      [580, 300]
    ])
    .nodeId((node) => node.id)
    .nodeAlign(api.sankeyLeft)
    .nodeWidth(15)
    .nodePadding(10)
    .iterations(32)
    .circularLinkGap(request.overflowGap ?? 12)
  // Compare row orders under the same declared process stages and return-edge set.
  if (request.kind === "circular") draw.nodeSort((node) => node.layer)
  draw
    .nodes(structuredClone(request.nodes))
    .links(structuredClone(request.edges))
  const graph = draw()
  const rows = graph.nodes.toSorted((a, b) => a.y0 - b.y0)
  const order = result.blocks.map((_, layer) =>
    rows.filter((node) => node.column === layer).map((node) => node.id)
  )
  assert.deepEqual(
    order.map((block) => block.toSorted()),
    result.blocks.map((block) => block.toSorted())
  )
  const returns = graph.links.filter((edge) => edge.circular)
  assert.deepEqual(
    returns.map((edge) => edge.id).sort(),
    result.graph.edges
      .filter((edge) => edge.route === "return")
      .map((edge) => edge.id)
      .sort()
  )
  for (const edge of returns) {
    assert.ok(
      edge.path &&
        edge.width > 0 &&
        edge._circularWidth === edge.width &&
        !edge._circularStub
    )
  }
  return {
    reference: {
      label: "Semiotic layer order",
      order,
      score: orderedScore(request, order)
    }
  }
}

const cases = [
  [
    "process",
    "Packing and quality",
    "Timed handoffs between shipping and quality. Compare the cost of separating the two groups."
  ],
  [
    "process-limited",
    "Fulfillment · bounded search",
    "Ten lanes admit 3,628,800 orders. The budget allows 64 evaluations."
  ],
  [
    "circular",
    "Production with rework",
    "Two return flows leave the production line. Change their side and clearance to inspect the routing."
  ],
  [
    "dag",
    "Build and release",
    "Seven dependencies form three layers. Two links span the middle layer. Layers follow the longest upstream path."
  ]
]

try {
  const api = bundleReference()
  const gallery = { version: 1, cases: [] }
  for (const [id, title, description] of cases) {
    const fixture = JSON.parse(
      readFileSync("fixtures/network/" + id + ".json", "utf8")
    )
    if (id === "process") checkProcessPermutations(api, fixture)
    const entry = { id, kind: fixture.kind, title, description, variants: [] }
    const routing =
      fixture.kind === "circular"
        ? ["top", "bottom"].flatMap((overflowSide) =>
            [12, 28].map((overflowGap) => ({ overflowSide, overflowGap }))
          )
        : [{}]
    const priorities =
      fixture.kind === "dag"
        ? ["crossings", "groups", "clearance"]
        : ["crossings", "groups"]
    for (const priority of priorities) {
      for (const settings of routing) {
        const request = { ...fixture, priority, ...settings }
        const result = rust(request)
        const comparison =
          request.kind === "process"
            ? processComparison(api, request, result)
            : layeredComparison(api, request, result)
        const mutations =
          id !== "process-limited" && entry.variants.length === 0
        const proof = verify ? prove(request, result, mutations) : undefined
        entry.variants.push({ priority, request, result, proof, ...comparison })
        console.log(
          id,
          priority,
          ...Object.values(settings),
          result.status,
          result.optimized.score,
          proof?.scope ?? "unverified"
        )
      }
    }
    gallery.cases.push(entry)
  }
  // Preserve the previous reviewed artifact if any check fails.
  writeFileSync(outputPath + ".tmp", wire(gallery))
  renameSync(outputPath + ".tmp", outputPath)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
