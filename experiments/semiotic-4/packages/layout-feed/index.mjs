export * from "@semiotic-experiment/host-core/core/marks.js"
export * from "@semiotic-experiment/host-core/core/partition.js"
import { animateOwner, animationOptions, networkMarks, physicsMarks, needsMarks } from "./animation.mjs"
import { openTransaction } from "./transaction.mjs"
import { encode, loadEngine } from "./engine.mjs"
import { layoutReading, readRelations } from "./readings.mjs"
import { layoutCapabilities, measurePage, readContainment } from "./measures.mjs"

function record(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`Expected an object for ${name}`)
  return value
}

function collections(value, primary, fields) {
  if (Array.isArray(value)) return { [primary]: value }
  record(value, "push")
  if (!Object.keys(value).some(key => fields.includes(key))) return { [primary]: [value] }
  for (const [key, batch] of Object.entries(value)) {
    if (!fields.includes(key) || !Array.isArray(batch))
      throw new TypeError(`Expected an array for a supported collection, received ${key}`)
  }
  return value
}

function initialize(source, fields, primary, data) {
  const result = { ...source }
  if (data !== undefined) {
    const named = collections(data, primary, fields)
    for (const [key, batch] of Object.entries(named)) {
      if (Object.hasOwn(result, key)) throw Error(`Specify data or ${key} once`)
      result[key] = batch
    }
  }
  for (const key of fields) {
    if (!Object.hasOwn(result, key)) result[key] = []
    if (!Array.isArray(result[key])) throw new TypeError(`Expected an array for ${key}`)
  }
  return result
}

async function owner(request, source, fields, primary, options, family) {
  const nodeLabel = family === "network" ? options.nodeLabel : undefined
  if (nodeLabel !== undefined && (typeof nodeLabel !== "function" || primary !== "nodes"))
    throw TypeError("Expected a nodeLabel function on a network with nodes")
  // Materialize each name once at ingress, before committing any part of the
  // batch. Restyles, animations, readings and resets all use the owner's text.
  function named(batch) {
    if (!nodeLabel || !batch.nodes) return batch
    const nodes = batch.nodes.map(node => {
      const label = nodeLabel(Object.freeze({ ...record(node, "node") }))
      if (typeof label !== "string" || !label.trim()) throw TypeError("Expected nonempty text from nodeLabel")
      return { ...node, label }
    })
    return { ...batch, nodes }
  }
  // Serialize before the first await so a caller may immediately reuse its arrays.
  const initial = encode(named(request))
  const reading = { kind: request.kind, width: request.width, height: request.height,
    suppliedCandidates: fields.includes("candidates"),
    ...(request.recipe && { recipe: { chart: request.recipe.chart } }) }
  const bodyIds = family === "physics" && !request.recipe ? request.bodies.map(row => row.id) : undefined
  let revision = 0
  const bodies = options.animation && family === "physics" && !request.recipe ? structuredClone(request.bodies) : undefined
  const engine = await loadEngine(source, { motionRoutes: family === "network" && (options.motionRoutes || (needsMarks(options.animation) && !options.projectAnimation)) })
  const transaction = openTransaction(engine, initial)
  // The direct PhysicsFrame report contains positions in source order. Keep just the
  // accepted body metadata needed to interpret those positions when animation is enabled.
  const { snapshot } = transaction
  const motion = await animateOwner(options, () => family === "network" ? networkMarks(snapshot()) : physicsMarks(snapshot(), bodies), snapshot)
  return {
    animation: motion?.controller,
    get presentationError() { return motion?.error ?? null },
    snapshot,
    semanticScene(offset, limit) { return layoutReading(snapshot(), reading, bodyIds, revision, offset, limit) },
    readingCapabilities() { return layoutCapabilities(snapshot(), reading) },
    measure(id) {
      const selected = layoutCapabilities(snapshot(), reading).measures.find(measure => measure.id === id)
      if (!selected) throw RangeError("Unavailable reading " + id)
      return { semanticScene(offset, limit) { return measurePage(snapshot(), reading, selected, revision, offset, limit) } }
    },
    ...(family === "network" && {
      relations(id) { return readRelations(snapshot(), id, revision) },
      containment(id) { return readContainment(snapshot(), reading, id, revision) }
    }),
    push(value) {
      transaction.active()
      const batch = collections(value, primary, fields)
      if (Object.values(batch).some(rows => rows.length)) {
        transaction.commit(named(batch))
        revision++
        if (bodyIds && batch.bodies) for (const row of batch.bodies) bodyIds.push(row.id)
        if (bodies && batch.bodies) for (const row of batch.bodies) bodies.push(structuredClone(row))
        motion?.update()
      }
      return snapshot()
    },
    dispose() {
      try { motion?.controller.dispose() } finally { transaction.dispose() }
    }
  }
}

export function createNetworkChart(request, options = {}) {
  const source = options.source ?? new URL("./dist/network-author.wasm", import.meta.url)
  const { data, animation, ...config } = record(request, "network request")
  options = animationOptions(options, animation)
  if (typeof config.kind !== "string") throw TypeError("Expected a network kind")
  const ranked = config.kind !== "process-optimal" && (config.kind === "rank" || config.evidenceId !== undefined)
  if (!ranked && config.kind.endsWith("-optimal") && config.includeScene === undefined &&
      needsMarks(options.animation) && !options.projectAnimation) config.includeScene = true
  const fields = ranked ? ["candidates"] : ["nodes", "edges"]
  return owner(initialize(config, fields, fields[0], data), source, fields, fields[0], options, "network")
}

const recipes = new Map([
  ...["UnitPileChart", "CollisionSwarmChart", "GaltonBoardChart", "EventDropChart", "PhysicsCustomChart"].map(chart => [chart, ["data"]]),
  ["CrucibleChart", ["data", "combines"]], ["GauntletChart", ["data", "remove"]]
])

export function createPhysicsChart(request, options = {}) {
  const source = options.source ?? new URL("./dist/physics-feed.wasm", import.meta.url)
  const { data, animation, ...config } = record(request, "physics request")
  options = animationOptions(options, animation)
  if (!Object.hasOwn(config, "recipe")) {
    if (config.chart !== "StreamPhysicsFrame" && !recipes.has(config.chart)) throw Error(`Unknown physics chart ${config.chart}`)
    return owner(initialize(config, ["bodies"], "bodies", data), source, ["bodies"], "bodies", options, "physics")
  }
  const recipe = record(config.recipe, "physics recipe")
  const fields = recipes.get(recipe.chart)
  if (!fields) throw Error(`Unknown physics chart ${recipe.chart}`)
  const spec = initialize(record(recipe.spec, "recipe spec"), fields, fields[0], data)
  return owner({ ...config, recipe: { ...recipe, spec } }, source, fields, fields[0], options, "physics")
}

export { createCountChart } from "./count.mjs"

export { paintAnimationOverlay } from "./animation.mjs"
export * from "./charts.mjs"
