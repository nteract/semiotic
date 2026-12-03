import { animateOwner, animationOptions, networkMarks, physicsMarks, needsMarks } from "./animation.mjs"
import { encode, loadEngine } from "./engine.mjs"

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
  // Serialize before the first await so a caller may immediately reuse its arrays.
  const initial = encode(request)
  const bodies = options.animation && family === "physics" && !request.recipe ? structuredClone(request.bodies) : undefined
  const engine = await loadEngine(source)
  if (needsMarks(options.animation) && !options.projectAnimation && family === "network") engine.enableMotionRoutes()
  let last = engine.call("feed_open", initial)
  // The direct PhysicsFrame report contains positions in source order. Keep just the
  // accepted body metadata needed to interpret those positions when animation is enabled.
  function snapshot() {
    if (last === undefined) throw Error("Chart is disposed")
    return JSON.parse(last)
  }
  const motion = await animateOwner(options, () => family === "network" ? networkMarks(snapshot()) : physicsMarks(snapshot(), bodies), snapshot)
  return {
    animation: motion?.controller,
    get presentationError() { return motion?.error ?? null },
    snapshot,
    push(value) {
      if (last === undefined) throw Error("Chart is disposed")
      const batch = collections(value, primary, fields)
      if (Object.values(batch).some(rows => rows.length)) {
        last = engine.call("feed_push", encode(batch))
        if (bodies && batch.bodies) for (const row of batch.bodies) bodies.push(structuredClone(row))
        motion?.update()
      }
      return snapshot()
    },
    dispose() { motion?.controller.dispose(); engine.dispose(); last = undefined }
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
  ...["UnitPileChart", "CollisionSwarmChart", "GaltonBoardChart", "EventDropChart", "ProcessFlowChart", "ChainReactionChart", "PhysicsCustomChart"].map(chart => [chart, ["data"]]),
  ["CrucibleChart", ["data", "combines"]], ["GauntletChart", ["data", "remove"]],
  ["PacketFlowChart", ["links", "nodes"]], ["FlowCircuitChart", ["modules", "pipes"]]
])

export function createPhysicsChart(request, options = {}) {
  const source = options.source ?? new URL("./dist/physics-feed.wasm", import.meta.url)
  const { data, animation, ...config } = record(request, "physics request")
  options = animationOptions(options, animation)
  if (!Object.hasOwn(config, "recipe"))
    return owner(initialize(config, ["bodies"], "bodies", data), source, ["bodies"], "bodies", options, "physics")
  const recipe = record(config.recipe, "physics recipe")
  const fields = recipes.get(recipe.chart)
  if (!fields) throw Error(`Unknown physics chart ${recipe.chart}`)
  const spec = initialize(record(recipe.spec, "recipe spec"), fields, fields[0], data)
  return owner({ ...config, recipe: { ...recipe, spec } }, source, fields, fields[0], options, "physics")
}

export { createCountChart } from "./count.mjs"

export { paintAnimationOverlay } from "./animation.mjs"
export { mountHistogram, mountHeatmap, mountWaterfall } from "./charts.mjs"
