// Small, separated inputs with hand-specified readings. Every disk reaches
// its target in 16 ticks without a collision. These expectations depend on
// the authored cases below, never on a body or region returned by the solver.
import { isDeepStrictEqual } from "node:util"
import type { Request } from "./fixtures.mts"

const point = (x: number, y: number) => ({ x, y })
const still = point(0, 0)
const rect = (left: number, right: number, top = 14, bottom = 166) =>
  ({ left, right, top, bottom })
type Case = {
  spec: Request
  semantics: Request[]
  bodies: Request[]
  context: Request
  contacts: "observe" | "exchange"
  gravity: ReturnType<typeof point>
}

// A unit, a bin, a time window, a stage, a gate or a product can each
// designate one column. Give every observation its own column.
function drops(spec: Request, labels: string[], entries: [number, Request, number?][]): Case {
  const cut = (i: number) => 8 + Math.floor(i * 304 / labels.length)
  const zones = labels.map((label, i) => ({ label, ...rect(cut(i), cut(i + 1)) }))
  const bodies = entries.map(([index, { id }, radius = 9]) => {
    const region = rect(cut(index), cut(index + 1))
    const x = Math.floor((region.left + region.right) / 2)
    const y = 166 - radius
    const target = point(x, y)
    return {
      id, radius, region, position: point(x, 15 + radius), velocity: still, target, fixed: false,
      alternatives: [target, point(x, y - 2 * radius), point(x - 2 * radius, y), point(x + 2 * radius, y)]
    }
  })
  const bodyLabels = Object.fromEntries(entries.map(([index, { id }]) => [id, id + " · " + labels[index]]))
  return { spec, bodies, semantics: entries.map(([, row]) => row), contacts: "observe",
    gravity: point(0, 2), context: { zones, paths: [], pins: [], bodyLabels } }
}

const cases: Record<string, (expanded: boolean) => Case> = {
  UnitPileChart(more) {
    const data = [{ id: "a", category: "Ship", value: 4 }, { id: "b", category: "Test", value: 1 }]
    const entries: [number, Request, number][] = [[0, { id: "a-0", sourceId: "a", category: "Ship", amount: 4 }, 9]]
    if (more) entries.push([1, { id: "b-0", sourceId: "b", category: "Test", amount: 1 }, 5])
    return drops({ unitValue: 4, data: data.slice(0, entries.length) }, more ? ["Ship", "Test"] : ["Ship"], entries)
  },
  GaltonBoardChart(more) {
    const data = [{ id: "a", value: 20 }, { id: "b", value: 100 }].slice(0, more ? 2 : 1)
    return drops({ bins: 3, extent: [0, 100], data }, ["Bin 1", "Bin 2", "Bin 3"],
      data.map((row, i) => [2 * i, { ...row, bin: 2 * i }]))
  },
  EventDropChart(more) {
    const data = [{ id: "pulse", time: 12, watermarkAtArrival: 0 },
      { id: "late", time: 16, watermarkAtArrival: 20 }].slice(0, more ? 2 : 1)
    return drops({ width: 10, data }, ["Window 10", "Late arrivals"],
      data.map(({ id, time }, i) => [i, { id, time, window: 1, late: i === 1 }]))
  },
  ProcessFlowChart(more) {
    const stages = ["Intake", "Review", "Ship"]
    const data = [{ id: "a", stage: "Review", work: 4 }, { id: "b", stage: "Ship", work: 2 }].slice(0, more ? 2 : 1)
    return drops({ stages, data }, stages, data.map((row, i) => [i + 1, row]))
  },
  GauntletChart(more) {
    const data = [{ id: "a", negatives: ["risk"] }, { id: "b", negatives: ["risk", "risk"] }].slice(0, more ? 2 : 1)
    return drops({ remove: ["risk"], data }, ["No remaining load", "Remaining load"],
      data.map(({ id }, i) => [i, { id, remaining: i ? ["risk"] : [], viability: i ? 67 : 75 }]))
  },
  CrucibleChart(more) {
    const data = [{ id: "copper", amount: 9 }, { id: "tin", amount: 4 }, { id: "stock", amount: 3 }].slice(0, more ? 3 : 2)
    const combines = [{ product: "bronze", sources: ["copper", "tin"], loss: 1 }]
    const products: [number, Request][] = [[1, { id: "bronze", amount: 12, product: true, totalLoss: 1 }]]
    if (more) products.push([0, { id: "stock", amount: 3, product: false, totalLoss: 1 }])
    return drops({ data, combines }, ["Source", "Product"], products)
  },
  CollisionSwarmChart(more) {
    const data = [{ id: "a", group: "North", x: 25 }, { id: "b", group: "South", x: 75 }].slice(0, more ? 2 : 1)
    const zones = more ? [{ label: "North", ...rect(8, 312, 14, 90) }, { label: "South", ...rect(8, 312, 90, 166) }]
      : [{ label: "North", ...rect(8, 312) }]
    const bodies = data.map(({ id }, i) => {
      const x = i ? 230 : 90
      const y = more ? (i ? 128 : 52) : 90
      return { id, radius: 9, velocity: still, position: point(x, y), target: point(x, y), fixed: false,
        region: rect(x - 9, x + 9, zones[i].top, zones[i].bottom), alternatives: [point(x, y - 18), point(x, y + 18)] }
    })
    const bodyLabels = Object.fromEntries(data.map(({ id, group, x }) => [id, [id, group, x].join(" · ")]))
    return { spec: { extent: [0, 100], data }, bodies, semantics: data, gravity: still, contacts: "exchange",
      context: { zones, paths: [], pins: [], bodyLabels } }
  },
  PacketFlowChart(more) {
    const nodes = [{ id: "A", x: 40, y: 50 }, { id: "B", x: 280, y: 50 }, { id: "C", x: 280, y: 150 }]
    const links = [{ id: "east", source: "A", target: "B", value: 10 },
      { id: "south", source: "B", target: "C", value: 5 }].slice(0, more ? 2 : 1)
    const pins = nodes.map(({ id, x, y }) => ({ label: id, x, y, radius: 4 }))
    const paths = [{ label: "east", points: [point(40, 50), point(280, 50)] },
      { label: "south", points: [point(280, 50), point(280, 150)] }].slice(0, links.length)
    const bodies = [100, 220].map((x, i) => ({
      id: "east-packet-" + i, radius: 5, position: point(x - 32, 50), velocity: point(2, 0),
      target: point(x, 50), fixed: false, region: rect(35, 285, 45, 55),
      alternatives: [point(x - 10, 50), point(x + 10, 50)]
    }))
    if (more) bodies.push({
      id: "south-packet-0", radius: 5, position: point(280, 68), velocity: point(0, 2),
      target: point(280, 100), fixed: false, region: rect(275, 285, 45, 155),
      alternatives: [point(280, 90), point(280, 110)]
    })
    const semantics = bodies.map(({ id }, i) => i < 2
      ? { id, route: "east", source: "A", target: "B", throughput: 10, packets: 2 }
      : { id, route: "south", source: "B", target: "C", throughput: 5, packets: 1 })
    const bodyLabels = Object.fromEntries(bodies.map(({ id }, i) => [id, i < 2 ? "A → B · packet " + (i + 1) : "B → C · packet 1"]))
    return { spec: { nodes, links, unitsPerPacket: 5 }, bodies, semantics, gravity: still, contacts: "observe",
      context: { zones: [], pins, paths, bodyLabels } }
  },
  PhysicsCustomChart(more) {
    const data = [
      { id: "east", start: point(40, 50), velocity: point(3, 0), target: point(88, 50), radius: 9, fixed: false, sites: [point(80, 50)] },
      { id: "pin", start: point(190, 90), velocity: still, target: point(190, 90), radius: 5, fixed: true, sites: [] }
    ].slice(0, more ? 2 : 1)
    const bodies = data.map(({ start, sites, ...body }) => ({ ...body, position: start, alternatives: sites }))
    const bodyLabels = Object.fromEntries(data.map(({ id }) => [id, id]))
    return { spec: { gravity: still, data }, bodies, semantics: data.map(({ id, fixed }) => ({ id, fixed })),
      gravity: still, contacts: "exchange", context: { zones: [], paths: [], pins: [], bodyLabels } }
  }
}

export const additionalRecipes = Object.keys(cases)
export const chainRecipes = ["ChainReactionChart", "FlowCircuitChart"] as const

export function additionalFrame(chart: string, expanded: boolean) {
  return { version: 1, budget: 512, priority: "separation", recipe: { chart, spec: cases[chart](expanded).spec } }
}

export function expectedRecipe(input: Request) {
  const { chart, spec } = input.recipe
  const fixture = [false, true].map(more => cases[chart](more)).find(c => isDeepStrictEqual(c.spec, spec))
  if (!fixture) throw Error("unknown recipe fixture for " + chart)
  const { bodies, gravity, contacts, context, semantics } = fixture
  const request = { version: 1, chart, width: 320, height: 180, gravity, contacts, ticks: 16,
    priority: input.priority, budget: input.budget, bodies }
  // Closed form for the chosen trajectories. Drops accelerate by two pixels
  // per tick until resting on the floor. Other paths have constant velocity.
  const trace = Array.from({ length: 17 }, (_, t) => bodies.map(({ position, velocity, target }) => {
    const y = position.y + t * velocity.y + (gravity.y ? t * (t + 1) : 0)
    return {
      x: position.x + t * velocity.x, vx: velocity.x,
      y: Math.min(y, target.y), vy: gravity.y && y >= target.y ? 0 : velocity.y + gravity.y * t
    }
  }))
  return { projection: { request, context, semantics }, report: { trace, optimized: { positions: bodies.map(b => b.target) } } }
}
