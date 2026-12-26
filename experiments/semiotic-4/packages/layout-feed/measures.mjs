import { inventoryAnchor, readingPage, selectedNetworkScene, relationshipReader } from "./readings.mjs"

const hierarchies = new Set(["tree", "cluster", "orbit", "treemap", "circlepack", "partition"])
const flows = new Set(["chord", "sankey", "process", "dag", "circular"])
const nodeWeights = new Set(["force", "arc", "radial", "matrix"])

function descriptor(id, label, scope, origin) { return { id, label, scope, origin } }
const leaf = descriptor("leaf-value", "Leaf weight", "hierarchy leaves", "network-report")
export { leaf as treemapLeafMeasure }
const branch = descriptor("subtree-value", "Subtree weight", "hierarchy branches", "network-report")
const incoming = descriptor("incoming", "Incoming flow", "flow nodes", "network-report")
const outgoing = descriptor("outgoing", "Outgoing flow", "flow nodes", "network-report")
const weight = descriptor("node-value", "Node weight", "weighted nodes", "network-report")

// These fields are emitted by the named Rust recipe in projection.semantics.
// Each row identifies one body, including fractional units split from one source.
const recipes = {
  GaltonBoardChart: [["value", "Measured value", "projected Galton observations"], ["bin", "Bin index (zero-based)", "projected Galton observations"]],
  EventDropChart: [["time", "Event time", "projected events"], ["window", "Window index", "projected events"]],
  CollisionSwarmChart: [["x", "Measured x", "swarm observations"]],
  UnitPileChart: [["amount", "Amount in this unit", "projected unit bodies"]],
  ProcessFlowChart: [["work", "Work", "projected process items"]],
  ChainReactionChart: [["depth", "Dependency depth", "projected tasks"]],
  FlowCircuitChart: [["queued", "Queued amount", "module queue readings"]],
  GauntletChart: [["viability", "Computed viability", "projected gauntlet items"]],
  CrucibleChart: [["amount", "Remaining amount", "projected crucible items"]]
}
const groupField = {
  CollisionSwarmChart: ["group", "Group"], UnitPileChart: ["sourceId", "Source ID"],
  ProcessFlowChart: ["stage", "Stage"], ChainReactionChart: ["lane", "Lane"]
}

export function layoutCapabilities(report, request) {
  const recipe = request.recipe?.chart
  const hasScene = !request.suppliedCandidates && Array.isArray(selectedNetworkScene(report)?.nodes)
  const containment = hasScene && hierarchies.has(request.kind)
  let measures = []
  if (recipe && Array.isArray(report?.projection?.semantics)) {
    measures = (recipes[recipe] ?? []).map(([id, label, scope]) => descriptor(id, label, scope, "physics-projection"))
  } else if (containment) measures = [leaf, branch]
  else if (hasScene && flows.has(request.kind)) measures = [incoming, outgoing]
  else if (hasScene && nodeWeights.has(request.kind)) measures = [weight]
  return { containment, measures: measures.map(measure => ({ ...measure })) }
}

export function readContainment(report, request, id, revision) {
  const base = { sourceRevision: revision, id, parent: null, children: [] }
  const nodes = selectedNetworkScene(report)?.nodes
  if (request.suppliedCandidates || !Array.isArray(nodes) || !hierarchies.has(request.kind))
    return { ...base, status: "unsupported" }
  const node = nodes.find(n => n.id === id)
  if (!node) return { ...base, status: "not-found" }
  return { ...base, status: "answered", parent: node.parent ?? null, children: nodes.filter(n => n.parent === id).map(n => n.id) }
}

function measuredRow(id, category, value, shape, field) {
  if (typeof id !== "string" || typeof category !== "string" || (value !== null && !Number.isFinite(value)))
    throw Error("Invalid reported measurement for " + field)
  return { id, cells: [category, value], shape: value === null ? null : shape, missing: value === null ? [field] : [] }
}

function nodeShape(node) {
  if (node.shape === "rect")
    return { kind: "rect", x: node.left, y: node.top, width: node.width, height: node.height }
  return { kind: "point", x: node.x, y: node.y, radius: node.shape === "circle" ? node.r : 0 }
}

function networkRows(scene, field) {
  const { nodes, inventory } = scene
  if (inventory) return nodes.map((node, i) =>
    measuredRow(node.id, node.label ?? node.id, node[field],
      inventoryAnchor(scene, inventory.lanes[i]).shape, field))
  const isLeafReading = field === leaf.id
  const split = isLeafReading || field === branch.id
  const parents = split ? new Set(nodes.map(n => n.parent)) : null
  const key = split || field === weight.id ? "value" : field
  return nodes.filter(node => !parents || parents.has(node.id) !== isLeafReading)
    .map(node => measuredRow(node.id, node.label ?? node.id, node[key], nodeShape(node), key))
}

function physicsRows(report, recipe, field) {
  const { semantics, request } = report.projection
  const positions = report.report.optimized.positions
  const bodies = new Map(request.bodies.map((body, index) => [body.id, { body, position: positions[index] }]))
  const group = groupField[recipe]?.[0] ?? "id"
  return semantics.map(row => {
    const located = bodies.get(row.id)
    if (!located?.position) throw Error("No committed position for projected body " + row.id)
    const { x, y } = located.position
    return measuredRow(row.id, row[group], row[field], { kind: "point", x, y, radius: located.body.radius }, field)
  })
}

export function measurePage(report, request, measure, revision, offset, limit) {
  const recipe = request.recipe?.chart
  const source = recipe ? report.projection.request : selectedNetworkScene(report) ?? { ...request, nodes: [] }
  const rows = recipe ? physicsRows(report, recipe, measure.id) : networkRows(source, measure.id)
  if (report?.tilingReport) {
    const indices = new Map(report.tilingReport.sourceOrder.map((id, i) => [id, i]))
    rows.sort((a, b) => indices.get(a.id) - indices.get(b.id))
  }
  const category = recipe ? groupField[recipe]?.[1] ?? "Body ID" : "Node"
  const page = readingPage({ component: recipe ?? request.kind, frameType: recipe ? "physics" : "network",
    title: measure.label, basis: "projection", scope: measure.scope, columns: [category, measure.label],
    width: source.width, height: source.height, revision,
    relationships: !recipe && relationshipReader(source, request.kind) }, rows, offset, limit)
  page.evidence.measure = { ...measure }
  return page
}
