import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

export function buildHandbookFlowPorts(experiment, authorReport) {
  const request = JSON.parse(
    readFileSync(
      resolve(experiment, "fixtures/frames/port-layout.json"),
      "utf8"
    )
  )
  const { candidates, ranking } = authorReport(request)
  const optimized = candidates[ranking.selected].scene
  const { inputOrderCrossings, minimumCrossings } =
    optimized.portPlacement.quality
  const nodes = new Map(optimized.nodes.map((node) => [node.id, node]))
  // Replay the former input-order stacking on these same native node bands.
  // The example is a forward, two-column transfer; each mark uses one unit.
  const unit =
    32 /
    Math.max(
      ...optimized.nodes.map((node) => Math.max(node.incoming, node.outgoing))
    )
  const sent = new Map()
  const received = new Map()
  const port = (slots, node, amount, total) => {
    const used = slots.get(node.id) ?? 0
    slots.set(node.id, used + amount)
    return node.y + (used + amount / 2 - total / 2) * unit
  }
  const edges = optimized.edges.map((edge, i) => {
    assert.equal(edge.id, request.edges[i].id)
    const a = nodes.get(edge.source)
    const b = nodes.get(edge.target)
    const from = port(sent, a, edge.value, a.outgoing)
    const to = port(received, b, edge.value, b.incoming)
    const path = `M ${a.x + a.width / 2} ${from} L ${b.x - b.width / 2} ${to}`
    return { ...edge, path }
  })
  const { portPlacement, ...drawing } = optimized
  return {
    inputOrder: { ...drawing, edges },
    optimized,
    inputCrossings: inputOrderCrossings,
    crossings: minimumCrossings
  }
}
