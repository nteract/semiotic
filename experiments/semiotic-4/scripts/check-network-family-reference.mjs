import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { resolve, join } from "node:path"
import { readFileSync, writeFileSync } from "node:fs"

const [binary, installation, mode] = process.argv.slice(2)
if (!binary || !installation || (mode && mode !== "--write"))
  throw Error(
    "Usage: node scripts/check-network-family-reference.mjs NATIVE REFERENCE_INSTALL [--write]"
  )
const ref = createRequire(join(resolve(installation), "package.json"))
assert.equal(ref("semiotic/package.json").version, "3.15.0")
const recipes = ref("semiotic/recipes/core")
const core = ref("semiotic/atlas/core")
const { DependencyMatrix } = ref("semiotic/atlas")
const React = ref("react")
const { renderToStaticMarkup } = ref("react-dom/server")
const run = (mode, input) =>
  JSON.parse(
    execFileSync(resolve(binary), [mode], {
      input: JSON.stringify(input),
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8"
    })
  )
const fixtures = JSON.parse(
  readFileSync("fixtures/network-author/families.json", "utf8")
)

function parity(example) {
  const { kind, nodes, edges } = example.input
  const result = run("family", example.input)
  for (const c of result.candidates) {
    if (kind === "matrix") {
      const expected = recipes.adjacencyMatrix(nodes, edges, { order: c.order })
      const cells = c.scene.edges
        .map((e) => [e.source, e.target, e.value])
        .sort()
      assert.deepEqual(
        cells,
        expected.cells.map((e) => [e.source, e.target, e.value]).sort()
      )
    } else {
      const origin =
        kind === "arc"
          ? recipes.arcLayout(c.order)
          : recipes.circularLayout(c.order)
      for (const node of c.scene.nodes) {
        const { x, y } = origin[node.id]
        const expectedX =
          kind === "arc"
            ? x * c.scene.width
            : (x - 0.5) * c.scene.height + c.scene.width / 2
        assert.ok(
          Math.abs(node.x - expectedX) <= 0.00051 &&
            Math.abs(node.y - y * c.scene.height) <= 0.00051,
          kind + " position " + node.id
        )
      }
    }
  }
}
for (const c of fixtures.filter((e) =>
  ["arc", "radial", "matrix"].includes(e.input.kind)
))
  parity(c)

function atlasExample() {
  const groups = {
    Press: "Manufacture",
    Store: "Delivery",
    Studio: "Design",
    Mail: "Delivery",
    Bindery: "Manufacture",
    Copy: "Design"
  }
  const authored = Object.keys(groups)
  const revision = "press-dependencies-v1"
  const edges = [
    ["compose", "Studio", "Copy"],
    ["edits", "Copy", "Studio"],
    ["plate", "Copy", "Press"],
    ["proof", "Copy", "Press"],
    ["sheets", "Press", "Bindery"],
    ["stock", "Bindery", "Store"],
    ["retail", "Store", "Mail"],
    ["recount", "Store", "Store"]
  ].map(([id, source, target]) => ({ id, source, target }))
  const sectionIds = [...new Set(Object.values(groups))]
  const spec = {
    schemaVersion: "0.2",
    coordinate: { kind: "ordinal", sectionIds },
    relations: {
      directed: true,
      edgeIdRequired: true,
      parallelEdges: "keep-by-id",
      selfLoops: "keep-by-id"
    },
    measures: {},
    motifs: {
      catalogId: "atlas-core",
      catalogVersion: "1",
      countUnit: "embedding",
      anchor: "completion"
    },
    evidencePolicyId: "press-dependencies",
    dataRevision: revision,
    temporal: { kind: "snapshot" },
    forest: {
      display: {
        kind: "rooted-backbone",
        roots: ["Studio"],
        rankingPolicyId: "rooted-traversal:id-asc"
      },
      requiredPaths: { roots: ["Studio"], relationScopeId: "directed-admitted" }
    }
  }
  const prepared = core.prepareNetworkAtlas(spec, {
    graphRef: "press-dependencies",
    revision,
    nodes: authored.map((id) => ({ id, sectionId: groups[id] })),
    edges,
    occurrences: [],
    measureValues: []
  })
  assert.ok(prepared.ok, JSON.stringify(prepared.issues))
  const forest = core.prepareDependencyForest(prepared.atlas)
  const costs = { shortenLinks: 3, keepGroupsTogether: 2, keepOrder: 1 }
  const optimal = run("matrix-optimal", {
    kind: "matrix-optimal",
    nodes: authored.map((id) => ({ id, group: groups[id] })),
    edges: edges.map((edge) => ({ ...edge, value: 1 })),
    costs
  })
  assert.equal(optimal.optimal, true)
  const candidates = [
    ["authored", "Authored order", authored],
    [
      "supply",
      "Follow supply connections",
      ["Studio", "Copy", "Press", "Bindery", "Store", "Mail"]
    ],
    [
      "departments",
      "Keep departments together",
      ["Press", "Bindery", "Store", "Mail", "Studio", "Copy"]
    ],
    ["certified", "Exact directed matrix order", optimal.order]
  ].map(([id, name, order]) => {
    const rank = new Map(order.map((n, i) => [n, i]))
    const matrix = core.dependencyMatrix(forest, order)
    const html = renderToStaticMarkup(
      React.createElement(DependencyMatrix, { forest, nodeIds: order })
    )
    let shapeCount = 0
    const cells = matrix.map(({ source, target, edgeIds }) => {
      const i = rank.get(source),
        j = rank.get(target)
      const expected =
        source +
        " to " +
        target +
        ": " +
        edgeIds.join(", ") +
        ", count " +
        edgeIds.length
      assert.ok(
        html.includes('aria-label="' + expected + '"'),
        "released matrix must display the same original IDs and count"
      )
      shapeCount += edgeIds.length
      return {
        id: "cell/" + source + "/" + target,
        source,
        target,
        contributors: edgeIds,
        records: edgeIds.map((id) => ({ id, source, target, value: 1 })),
        value: edgeIds.length,
        shape: "cell",
        path: `M${120 + 50 * j},${48 + 50 * i}h50v50h-50Z`
      }
    })
    assert.equal(shapeCount, edges.length)
    let inversions = 0,
      groupGaps = 0
    for (const [i, a] of authored.entries())
      for (const b of authored.slice(i + 1)) {
        if (rank.get(a) > rank.get(b)) inversions++
        if (groups[a] === groups[b])
          groupGaps += Math.abs(rank.get(a) - rank.get(b)) - 1
      }
    const scene = {
      width: 600,
      height: 400,
      nodes: order.map((id, i) => ({
        id,
        label: id,
        group: groups[id],
        value: 1,
        shape: "circle",
        x: 97,
        y: 73 + 50 * i,
        r: 6
      })),
      edges: cells,
      guides: order.map((label, i) => ({
        kind: "column",
        label,
        x: 145 + 50 * i,
        y: 40
      }))
    }
    const metrics = {
      keepOrder: inversions,
      keepGroupsTogether: groupGaps,
      shortenLinks: cells.reduce(
        (sum, c) =>
          sum + c.value * Math.abs(rank.get(c.source) - rank.get(c.target)),
        0
      )
    }
    return { id, name, order, scene, metrics }
  })
  // The released projection and React component above used the Rust winner as
  // their node order. The directed cells retain record counts and identities.
  const certified = candidates.pop()
  assert.deepEqual(certified.metrics, optimal.metrics)
  assert.equal(
    Object.entries(costs).reduce(
      (sum, [key, price]) => sum + price * certified.metrics[key],
      0
    ),
    optimal.lowerBound
  )
  return {
    id: "dependencyMatrix",
    title: "Press dependencies",
    description:
      "These directed cells come from the published DependencyMatrix. Changing the row and column order preserves the contributing edge IDs, including reciprocal paths, parallel records and a self-loop.",
    input: {
      kind: "dependencyMatrix",
      evidenceId:
        "sha256:" +
        createHash("sha256")
          .update(prepared.atlas.analysisRevision)
          .digest("hex"),
      authored: "authored",
      measures: {
        keepOrder: "Pairs of rows reversed from the authored order.",
        keepGroupsTogether:
          "Intervening rows between departments' members, summed over pairs.",
        shortenLinks:
          "Cell distance from the diagonal times the number of original directed records, summed across cells."
      },
      goals: { keepGroupsTogether: 25, shortenLinks: 75, keepOrder: 10 },
      candidates
    }
  }
}
const example = atlasExample()
const fixturePath = "fixtures/network-author/dependency-matrix.json"
const wire = JSON.stringify(example) + "\n"
if (mode === "--write") writeFileSync(fixturePath, wire)
else
  assert.equal(
    readFileSync(fixturePath, "utf8"),
    wire,
    "regenerate the DependencyMatrix example from the pinned package"
  )
const output = run("rank", example.input)
const close = run("rank", { ...example.input, goals: { shortenLinks: true } })
assert.equal(close.candidates[close.ranking.selected].id, "supply")
assert.equal(output.evidenceId, example.input.evidenceId)
console.log(
  "Matched released arc positions, radial positions and symmetric cells across all candidate orders. Replayed three preset directed DependencyMatrix projections and the globally optimized node order with complete source IDs."
)
