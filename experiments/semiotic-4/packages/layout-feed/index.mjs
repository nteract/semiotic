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

async function owner(request, source, fields, primary) {
  // Serialize before the first await so a caller may immediately reuse its arrays.
  const initial = encode(request)
  const engine = await loadEngine(source)
  let last = engine.call("feed_open", initial)
  function snapshot() {
    if (last === undefined) throw Error("Chart is disposed")
    return JSON.parse(last)
  }
  return {
    snapshot,
    push(value) {
      if (last === undefined) throw Error("Chart is disposed")
      const batch = collections(value, primary, fields)
      if (Object.values(batch).some(rows => rows.length)) last = engine.call("feed_push", encode(batch))
      return snapshot()
    },
    dispose() { engine.dispose(); last = undefined }
  }
}

export function createNetworkChart(request, { source = new URL("./dist/network-author.wasm", import.meta.url) } = {}) {
  const { data, ...config } = record(request, "network request")
  if (typeof config.kind !== "string") throw TypeError("Expected a network kind")
  const ranked = config.kind !== "process-optimal" && (config.kind === "rank" || config.evidenceId !== undefined)
  const fields = ranked ? ["candidates"] : ["nodes", "edges"]
  return owner(initialize(config, fields, fields[0], data), source, fields, fields[0])
}

const recipes = new Map([
  ...["UnitPileChart", "CollisionSwarmChart", "GaltonBoardChart", "EventDropChart", "ProcessFlowChart", "ChainReactionChart", "PhysicsCustomChart"].map(chart => [chart, ["data"]]),
  ["CrucibleChart", ["data", "combines"]], ["GauntletChart", ["data", "remove"]],
  ["PacketFlowChart", ["links", "nodes"]], ["FlowCircuitChart", ["modules", "pipes"]]
])

export function createPhysicsChart(request, { source = new URL("./dist/physics-feed.wasm", import.meta.url) } = {}) {
  const { data, ...config } = record(request, "physics request")
  if (!Object.hasOwn(config, "recipe"))
    return owner(initialize(config, ["bodies"], "bodies", data), source, ["bodies"], "bodies")
  const recipe = record(config.recipe, "physics recipe")
  const fields = recipes.get(recipe.chart)
  if (!fields) throw Error(`Unknown physics chart ${recipe.chart}`)
  const spec = initialize(record(recipe.spec, "recipe spec"), fields, fields[0], data)
  return owner({ ...config, recipe: { ...recipe, spec } }, source, fields, fields[0])
}

export { createCountChart } from "./count.mjs"
