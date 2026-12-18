// Pilot measurement for the full hierarchy. Keep the focused strip scorecard separate.
import assert from "node:assert/strict"
import { pathToFileURL } from "node:url"
import { frame, type Request } from "./fixtures.mts"
import { wasm } from "./wasm.mts"

export function hierarchyFrame(expanded: boolean, adaptive: boolean): Request {
  const leaves = frame("treemap", expanded).nodes.slice(1)
  return {
    kind: "treemap",
    nodes: [
      { id: "analytics" },
      { id: "cluster", parent: "analytics" },
      { id: "graph", parent: "analytics" },
      ...leaves.map(({ id, value }: Request, i: number) => ({
        id,
        value,
        parent: i < 4 ? "cluster" : "graph",
        group: i % 2 ? "odd" : "even"
      }))
    ],
    intent: { priorities: ["parts", "separation"] },
    ...(adaptive && { tiling: { mode: "adaptive", viewport: { width: 600, height: 400 } } })
  }
}

export function measureHierarchy(input: Request, report: Request, plot = { width: 600, height: 400 }) {
  const scene = report.candidates[report.ranking.selected].scene
  const nodes = new Map<string, Request>(scene.nodes.map((n: Request) => [n.id, n]))
  const require = (ok: boolean, what: string) => {
    if (!ok) throw Error(what)
  }
  require(scene.width === 600 &&
    scene.height === 400 &&
    scene.nodes.length === input.nodes.length &&
    nodes.size === input.nodes.length, "wrong frame or node count")
  const sx = plot.width / scene.width,
    sy = plot.height / scene.height
  const points = new Map<string, [number, number]>()
  const root = input.nodes.find((n: Request) => n.parent === undefined)
  const total = nodes.get(root.id)?.value
  require(Number.isInteger(total) && total > 0, "invalid root mass")
  let gap = 0,
    deficit = 0
  const eps = 1e-7
  function visit(source: Request, parent?: Request): number {
    const n = nodes.get(source.id)!
    require(n?.shape === "rect" &&
      n.parent === source.parent &&
      n.group === source.group &&
      n.label === (source.label ?? source.id), "wrong node identity")
    require([n.left, n.top, n.width, n.height, n.x, n.y].every(Number.isFinite) &&
      n.width > 0 &&
      n.height > 0 &&
      Math.abs(n.left + n.width / 2 - n.x) <= 0.000501 &&
      Math.abs(n.top + n.height / 2 - n.y) <= 0.000501, "invalid rectangle")
    if (parent) {
      require(n.left >= parent.left - eps &&
        n.top >= parent.top - eps &&
        n.left + n.width <= parent.left + parent.width + eps &&
        n.top + n.height <= parent.top + parent.height + eps, "outside parent")
    } else require(n.left === 18 && n.top === 18 && n.width === 564 && n.height === 364, "wrong inset")
    const children = input.nodes.filter((c: Request) => c.parent === n.id)
    const value = children.length
      ? children.reduce((s: number, c: Request) => s + visit(c, n), 0)
      : (source.value ?? 1)
    require(value === n.value, "wrong mass")
    const share = value / total
    // Scene coordinates are rounded to 1e-9 logical units after grid validation.
    require(Math.abs((n.width * n.height) / (564 * 364) - share) <=
      Math.min(1e-9, share * 1e-5) + 5e-12, "wrong area")
    let covered = 0
    for (const [i, child] of children.entries()) {
      const a = nodes.get(child.id)!
      covered += a.width * a.height
      for (const other of children.slice(i + 1)) {
        const b = nodes.get(other.id)!
        require(a.left + a.width <= b.left + eps ||
          b.left + b.width <= a.left + eps ||
          a.top + a.height <= b.top + eps ||
          b.top + b.height <= a.top + eps, "overlap")
      }
    }
    if (children.length) {
      require(Math.abs(covered - n.width * n.height) <= 1e-6 * (children.length + 1), "incomplete coverage")
    } else {
      const w = n.width * sx,
        h = n.height * sy
      gap = Math.max(gap, w / h - 1, h / w - 1)
      deficit += Math.max(0, 18 - Math.min(w, h))
      points.set(n.id, [(n.left + n.width / 2) * sx, (n.top + n.height / 2) * sy])
    }
    return value
  }
  visit(root)
  return { gap, deficit, points }
}

// Integer normalization can tie different raw costs. Active goals break
// ties in Goal enum order, then the earliest equivalent proposal wins.
export function checkSelection({ ranking, candidates }: Request) {
  const { scores, selected, weights } = ranking
  assert.ok(candidates.length > 0)
  assert.equal(scores.length, candidates.length)
  const goals = ["keepGroupsTogether", "leaveRoom", "keepOrder", "balanceShapes"]
    .filter((goal) => weights[goal] > 0)
  const compare = (a: number, b: number) => {
    if (scores[a] !== scores[b]) return scores[a] - scores[b]
    for (const goal of goals) {
      const difference = candidates[a].metrics[goal] - candidates[b].metrics[goal]
      if (difference) return difference
    }
    return a - b
  }
  assert.equal(selected, [...scores.keys()].sort(compare)[0])
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const base = wasm(process.argv[2], "treemap")
  const candidate = wasm(process.argv[3], "treemap")
  for (const expanded of [false, true]) {
    const legacy = hierarchyFrame(expanded, false)
    const adaptive = hierarchyFrame(expanded, true)
    const control = base(legacy)() as Buffer
    assert.deepEqual(candidate(legacy)(), control, "default treemap changed")
    const before = measureHierarchy(legacy, JSON.parse(control.toString()))
    const run = candidate(adaptive)
    const bytes = run() as Buffer
    assert.deepEqual(run(), bytes, "nondeterministic adaptive treemap")
    const report = JSON.parse(bytes.toString())
    assert.equal(report.tilingReport.claim, "best-compared")
    checkSelection(report)
    const after = measureHierarchy(adaptive, report)
    assert.equal(after.points.size, expanded ? 7 : 6)
    console.log("Nested treemap", after.points.size, {
      legacy: { gap: before.gap, deficit: before.deficit },
      adaptive: { gap: after.gap, deficit: after.deficit }
    })
  }
}
