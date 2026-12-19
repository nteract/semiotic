import { readFileSync } from "node:fs"

const corpus = JSON.parse(
  readFileSync(new URL("./corpus.json", import.meta.url), "utf8")
)
export const families = [
  "treemap",
  "circlepack",
  "layered-dag",
  "sankey",
  "process",
  "circular",
  "axis-labels",
  "annotations",
  "physics",
  "arc",
  "radial",
  "chord",
  "matrix",
  "tree",
  "cluster",
  "partition",
  "force",
  "orbit"
] as const
export type Family = (typeof families)[number]
export const registeredFamilies = [...families, "chart-solvers"] as const
export type RegisteredFamily = (typeof registeredFamilies)[number]
export const headlessManifest = "crates/chart-solvers/Cargo.toml"
export type Request = Record<string, any>
type Pair = [string, number]
type Edge = [string, string, number]

export function frame(family: Family, expanded: boolean): Request {
  const sizes: Pair[] = corpus.sizes.slice(0, expanded ? 7 : 6)
  const months: Pair[] = corpus.storage.slice(0, expanded ? 8 : 7)
  const nodes = sizes.map(([id, value]) => ({ id, value }))
  if (family === "treemap")
    return {
      kind: "treemap-optimal",
      width: 600,
      height: 400,
      includeScene: true,
      nodes: [
        { id: "analytics" },
        ...nodes.map((n) => ({ ...n, parent: "analytics" }))
      ]
    }
  if (family === "circlepack")
    return {
      kind: "circlepack-optimal",
      width: 395,
      clearance: 3,
      includeScene: true,
      nodes
    }
  if (family === "axis-labels") {
    const labels = months.map(([date], i) => {
      const center = Math.round((i * 450) / (months.length - 1))
      // The fixed font and format reserve seven pixels per ISO date character.
      return {
        start: center - 35,
        end: center + date.length * 7 - 35,
        weight: i % 3 === 0 ? 3 : 1,
        required: i === 0
      }
    })
    return { gap: 4, plans: [{ penalty: 0, labels }] }
  }
  const anchors = months.map(([id, value], i) => ({
    id,
    x:
      48 +
      (family === "annotations"
        ? 51 * i
        : Math.round((357 * i) / (months.length - 1))),
    y: 190 - Math.round(value / 25000)
  }))
  if (family === "annotations") {
    return {
      bounds: { x: 0, y: 0, width: 460, height: 170 },
      gap: 4,
      labels: anchors
        .filter((_, i) => i % 2 === 0)
        .map((p) => ({ ...p, width: 58, height: 13, preferred: "ne" })),
      obstacles: anchors.map((p) => ({
        x: p.x - 2,
        y: p.y - 2,
        width: 4,
        height: 4
      }))
    }
  }
  if (family === "physics") {
    return {
      version: 1,
      chart: "StreamPhysicsFrame",
      width: 460,
      height: 170,
      ticks: 2,
      gravity: { x: 0, y: 0 },
      priority: "separation",
      budget: 512,
      bodies: anchors.map(({ id, x, y }) => ({
        id,
        radius: 6,
        position: { x, y },
        target: { x, y },
        alternatives: [{ x, y }],
        velocity: { x: 1, y: 0 }
      }))
    }
  }
  const flowNodes: Pair[] = corpus.flow.nodes.slice(
    0,
    expanded ? undefined : -1
  )
  const layer = new Map(flowNodes)
  const flowEdges: Edge[] = corpus.flow.edges.filter(
    ([a, b]: Edge) =>
      layer.has(a) &&
      layer.has(b) &&
      (family === "circular" || layer.get(b)! === layer.get(a)! + 1)
  )
  if (
    family === "tree" ||
    family === "cluster" ||
    family === "partition" ||
    family === "orbit"
  ) {
    return {
      kind: family + "-optimal",
      includeScene: true,
      nodes: [
        { id: "analytics" },
        ...nodes.map((n, i) => ({
          ...n,
          parent: "analytics",
          group: i < 4 ? "cluster" : "graph"
        }))
      ]
    }
  }
  if (family === "chord" || family === "circular") {
    const ports: string[] = corpus.airports.slice(0, expanded ? 7 : 6)
    return {
      kind: family + "-optimal",
      includeScene: true,
      nodes: ports.map((id, layer) =>
        family === "circular" ? { id, layer } : { id }
      ),
      edges: corpus.routes
        .filter(([a, b]: Edge) => ports.includes(a) && ports.includes(b))
        .map(([source, target, value]: Edge) => ({
          id: source + "-" + target,
          source,
          target,
          value
        })),
      ...(family === "chord" ? { searchBudget: 64 } : {})
    }
  }
  if (
    family === "arc" ||
    family === "radial" ||
    family === "matrix" ||
    family === "force"
  ) {
    return {
      kind: family + "-optimal",
      includeScene: true,
      nodes: flowNodes.map(([id]) => ({ id })),
      edges: flowEdges.map(([source, target, value]) => ({
        id: source + "-" + target,
        source,
        target,
        value
      })),
      ...(family === "force" ? { padding: 12 } : { searchBudget: 64 })
    }
  }
  const process = family === "process"
  return {
    kind:
      {
        "layered-dag": "dag",
        sankey: "sankey",
        circular: "circular",
        process: "process"
      }[family] + "-optimal",
    nodes: flowNodes.map(([id, index]) =>
      process ? { id } : { id, layer: index }
    ),
    edges: flowEdges.map(([source, target, value]) => ({
      id: source + "-" + target,
      source,
      target,
      value,
      ...(process
        ? { startTime: layer.get(source)! * 2, endTime: layer.get(target)! * 2 }
        : {})
    })),
    searchBudget: 64,
    includeScene: true
  }
}

/** A coupled graph with 32 nodes, measured separately from the small interactive fixtures. */
export function refinementFrame(expanded: boolean): Request {
  const { targets, additional } = corpus.refinement
  const width = targets[0].length
  const node = (layer: number, row: number) => String(layer * width + row)
  const links: number[][] = []
  targets.forEach((column: number[][], layer: number) =>
    column.forEach((rows, source) => rows.forEach(target => links.push([layer, source, target]))))
  if (expanded) links.push(...additional)
  return {
    kind: "dag-optimal", includeScene: true, searchBudget: 100_000,
    nodes: Array.from({length: width * (targets.length + 1)}, (_, i) => ({id: String(i), layer: Math.floor(i / width)})),
    edges: links.map(([layer, source, target], i) => ({
      id: "e" + i, source: node(layer, source), target: node(layer + 1, target), value: 1
    }))
  }
}

export function rankingFrame(expanded: boolean): Request {
  const source = new URL("../../../" + corpus.sources.ranking.path, import.meta.url)
  const { candidates, ...options } = JSON.parse(readFileSync(source, "utf8")).input
  const ids = expanded ? ["authored", "departments", "supply"] : ["authored", "departments"]
  const pool = ids.map(id => {
    const { scene, ...order } = candidates.find((c: Request) => c.id === id)
    return expanded ? { ...order, scene } : order
  })
  return { ...options, candidates: pool }
}

// Exercise both recipe compilers with a chain of six, then seven classes.
export function recipeFrame(chart: "ChainReactionChart" | "FlowCircuitChart", expanded: boolean): Request {
  const classes: Pair[] = corpus.sizes.slice(0, expanded ? 7 : 6)
  // A missing gauge, a measured zero, square-root steps and the radius cap.
  const queues = [undefined, 0, 3, 16, 99, 121, 1]
  const spec = chart === "ChainReactionChart" ? {
    data: classes.map(([id], i) => ({
      id, lane: "build", done: i === 0, dependsOn: i ? [classes[i - 1][0]] : []
    }))
  } : {
    modules: classes.map(([id], i) => queues[i] === undefined ? { id } : { id, queued: queues[i] }),
    pipes: classes.slice(1).map(([target], i) => ({ id: "p" + i, source: classes[i][0], target }))
  }
  return { version: 1, priority: "separation", budget: 512, recipe: { chart, spec } }
}
