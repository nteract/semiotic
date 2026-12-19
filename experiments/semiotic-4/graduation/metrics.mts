import { isDeepStrictEqual } from "node:util"
import { additionalRecipes, expectedRecipe } from "./recipe-controls.mts"
import { otherNetwork } from "./network-metrics.mts"
import type { Family, Request } from "./fixtures.mts"

type Point = [number, number]
type Rect = { x: number; y: number; width: number; height: number }
export type View = {
  hardViolations: string[]
  gap: number
  points: Map<string, Point>
}
const epsilon = 1e-7 // Subpixel tolerance only for geometry reconstructed from JSON doubles.

function pairs<T>(items: T[], visit: (a: T, b: T) => void) {
  items.forEach((a, i) => items.slice(i + 1).forEach((b) => visit(a, b)))
}

function overlap(a: Rect, b: Rect) {
  return (
    Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) + epsilon &&
    Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + epsilon
  )
}

export function inspect(family: Family, input: Request, output: Request): View {
  const hardViolations: string[] = []
  const points = new Map<string, Point>()
  const check = (valid: boolean, message: string) => {
    if (!valid) hardViolations.push(message)
  }
  function identities(actual: any[], expected: any[]) {
    const ids = new Set(actual.map((n) => n.id))
    check(
      ids.size === actual.length &&
        actual.length === expected.length &&
        expected.every((n) => ids.has(n.id)),
      "missing, duplicate or unexpected marks"
    )
  }
  function inBounds(r: Rect, b: Rect) {
    check(
      Object.values(r).every(Number.isFinite) &&
        r.width > 0 &&
        r.height > 0 &&
        r.x + epsilon >= b.x &&
        r.y + epsilon >= b.y &&
        r.x + r.width <= b.x + b.width + epsilon &&
        r.y + r.height <= b.y + b.height + epsilon,
      "invalid or clipped mark"
    )
  }
  let gap = 0
  if (family === "matrix" && input.candidates) {
    // The two pools have distinct minima. Check every normalized cost
    // against the source, including candidates the solver did not select.
    const { candidates, goals } = input
    const scores = candidates.map(() => 0)
    const ranges: Record<string, number[]> = {}
    for (const goal of Object.keys(goals)) {
      const costs = candidates.map((c: Request) => c.metrics[goal])
      const lo = Math.min(...costs)
      const hi = Math.max(...costs)
      ranges[goal] = [lo, hi]
      if (hi > lo) costs.forEach((cost: number, i: number) => {
        scores[i] += Math.floor(10000 * (cost - lo) / (hi - lo)) * goals[goal]
      })
    }
    const selected = scores.indexOf(Math.min(...scores))
    check(output.kind === input.kind && output.authored === input.authored &&
      output.evidenceId === input.evidenceId && output.scope === "supplied-measurements" &&
      isDeepStrictEqual(output.candidates, candidates) && isDeepStrictEqual(output.measures, input.measures),
      "supplied comparison changed its evidence")
    check(isDeepStrictEqual(output.ranking, { weights: goals, selected, scores, ranges }),
      "incorrect supplied ranking")
    candidates[selected].order.forEach((id: string, row: number) => points.set(id, [0, row]))
  } else if (family === "axis-labels") {
    const plan = input.plans[output.plan]
    if (!plan || !Array.isArray(output.selected))
      throw Error("missing axis plan or selection")
    const selected = new Set<number>(output.selected)
    check(
      selected.size === output.selected.length &&
        [...selected].every((i) => Number.isInteger(i) && plan.labels[i]),
      "invalid or duplicate tick indices"
    )
    const visible = plan.labels.filter((_: any, i: number) => selected.has(i))
    pairs<any>(visible, (a, b) =>
      check(
        a.end + input.gap <= b.start || b.end + input.gap <= a.start,
        "overlapping tick labels"
      )
    )
    plan.labels.forEach((label: any, i: number) => {
      check(!label.required || selected.has(i), "required tick omitted")
      // Membership costs one unit each time a previously present tick is shown/hidden.
      points.set(String(i), [selected.has(i) ? 1 : 0, 0])
    })
    // A legal selection cannot retain more than the entire plan's weight.
    const ceiling = Math.max(
      ...input.plans.map((p: any) =>
        p.labels.reduce(
          (total: number, label: any) => total + label.weight,
          -p.penalty
        )
      )
    )
    gap =
      ceiling -
      visible.reduce((s: number, l: any) => s + l.weight, -plan.penalty)
  } else if (family === "annotations") {
    identities(output.placements, input.labels)
    for (const placement of output.placements) {
      const r = placement.rect
      const label = input.labels.find((l: any) => l.id === placement.id)
      if (!label) continue
      inBounds(r, input.bounds)
      check(
        r.width === label.width && r.height === label.height,
        "label dimensions changed"
      )
      check(
        ![...input.obstacles, ...(input.reservedLabels ?? [])].some((o) =>
          overlap(r, o)
        ),
        "label occludes data or reserved text"
      )
      const center: Point = [
        r.x + r.width / 2 - label.x,
        r.y + r.height / 2 - label.y
      ]
      points.set(label.id, center)
      // Count unmet author preferences using measured coordinates, independently of reported slot.
      gap += Number(
        r.x !== label.x + input.gap || r.y + r.height !== label.y - input.gap
      )
    }
    pairs<any>(output.placements, (a, b) =>
      check(!overlap(a.rect, b.rect), "overlapping annotations")
    )
  } else if (family === "physics") {
    if (additionalRecipes.includes(input.recipe?.chart)) {
      const expected = expectedRecipe(input)
      check(isDeepStrictEqual(output.projection, expected.projection), "incorrect recipe projection")
      check(isDeepStrictEqual(output.report.trace, expected.report.trace), "unexpected recipe motion")
      check(isDeepStrictEqual(output.report.optimized.positions, expected.report.optimized.positions),
        "incorrect recipe placement")
      input = expected.projection.request
    } else if (input.recipe) {
      // Both fixtures form one horizontal chain. Derive the expected
      // centers from its length, independently of the reported projection.
      const { chart, spec } = input.recipe
      const rows = spec.data ?? spec.modules
      const { request, context, semantics } = output.projection
      const cut = (i: number) => 8 + Math.floor(304 * i / rows.length)
      const centers = rows.map((_: Request, i: number) => ({
        x: Math.floor((cut(i) + cut(i + 1)) / 2), y: 90
      }))
      const zero = { x: 0, y: 0 }
      const { bodies, ...board } = request
      check(isDeepStrictEqual(board, {
        version: 1, chart, ticks: 16, gravity: zero, width: 320, height: 180,
        contacts: "observe", budget: input.budget, priority: input.priority
      }), "incorrect recipe board")
      identities(request.bodies, rows)
      identities(semantics, rows)
      const region = (i: number) => ({ left: cut(i), right: cut(i + 1), top: 14, bottom: 166 })
      const zones = spec.data
        ? [{ label: rows[0].lane, left: 8, right: 312, top: 14, bottom: 166 }]
        : rows.map((row: Request, i: number) => ({ label: row.id, ...region(i) }))
      const labels = new Map<string, string>()
      const done = new Set(rows.filter((row: Request) => row.done).map((row: Request) => row.id))
      rows.forEach((row: Request, i: number) => {
        const radius = spec.data ? 9 : row.queued === undefined ? 4 : 5 + Math.min(10, Math.floor(Math.sqrt(row.queued)))
        const alternatives = spec.data ? [72, 108].map(y => ({ x: centers[i].x, y })) : []
        check(isDeepStrictEqual(bodies[i], {
          id: row.id, radius, fixed: !spec.data, velocity: zero, region: region(i),
          target: centers[i], position: centers[i], alternatives
        }), "incorrect recipe body")
        const reading = spec.data ? {
          id: row.id, lane: row.lane, depth: i, prerequisites: row.dependsOn,
          state: row.done ? "done" : row.dependsOn.every((id: string) => done.has(id)) ? "ready" : "waiting"
        } : { id: row.id, queued: row.queued ?? null }
        check(isDeepStrictEqual(semantics[i], reading), "incorrect recipe reading")
        labels.set(row.id, spec.data ? [row.id, row.lane, reading.state].join(" · ")
          : row.id + " · queue " + (row.queued ?? "unmeasured"))
      })
      const { paths, ...backdrop } = context
      check(isDeepStrictEqual(backdrop, { zones, pins: [], bodyLabels: Object.fromEntries(labels) }),
        "incorrect recipe context")
      check(isDeepStrictEqual(paths, rows.slice(1).map((row: Request, i: number) => ({
        label: spec.data ? rows[i].id + " → " + row.id : spec.pipes[i].id,
        points: centers.slice(i, i + 2)
      }))), "incorrect recipe connections")
      // Both chains start separated at their targets with no gravity or motion.
      const stationary = centers.map((point: Request) => ({ ...point, vx: 0, vy: 0 }))
      check(output.report.trace.every((step: Request[]) => isDeepStrictEqual(step, stationary)),
        "unexpected recipe motion")
      check(isDeepStrictEqual(output.report.optimized.positions, centers), "incorrect recipe placement")
      input = request
    }
    const placed = output.report.optimized.positions
    check(placed.length === input.bodies.length, "body count changed")
    const trace = output.report.trace
    check(trace.length === input.ticks + 1, "physics tick skipped")
    for (const step of trace) {
      check(step.length === input.bodies.length, "missing trajectory body")
      step.forEach((p: any, i: number) => {
        const r = input.bodies[i].radius
        inBounds(
          { x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r },
          { x: 0, y: 0, width: input.width, height: input.height }
        )
      })
      const trajectoryDisks = step.map((p: any, i: number) => ({
        ...p,
        r: input.bodies[i].radius
      }))
      pairs<any>(trajectoryDisks, (a, b) =>
        check(
          Math.hypot(a.x - b.x, a.y - b.y) + epsilon >= a.r + b.r,
          "overlap during trajectory"
        )
      )
    }
    const disks = placed.map((p: any, i: number) => {
      const b = input.bodies[i]
      if (!b) throw Error("unexpected body")
      const r = b.radius
      inBounds(
        { x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r },
        { x: 0, y: 0, width: input.width, height: input.height }
      )
      check(
        [...b.alternatives, trace.at(-1)[i]].some(
          (option) => option.x === p.x && option.y === p.y
        ),
        "body left its placement domain"
      )
      points.set(b.id, [p.x, p.y])
      gap += (p.x - b.target.x) ** 2 + (p.y - b.target.y) ** 2
      return { ...p, r }
    })
    pairs<any>(disks, (a, b) =>
      check(
        Math.hypot(a.x - b.x, a.y - b.y) + epsilon >= a.r + b.r,
        "overlapping bodies"
      )
    )
  } else if (
    [
      "arc",
      "radial",
      "matrix",
      "chord",
      "tree",
      "cluster",
      "orbit",
      "force",
      "partition"
    ].includes(family)
  ) {
    gap = otherNetwork(family, input, output, check, points)
  } else {
    const scene = output.scene
    const expected =
      family === "treemap"
        ? input.nodes.filter((n: any) => n.parent)
        : input.nodes
    identities(scene.nodes, expected)
    check(
      Number.isFinite(scene.width) &&
        Number.isFinite(scene.height) &&
        scene.width > 0 &&
        scene.height > 0,
      "invalid viewport"
    )
    const bounds = { x: 0, y: 0, width: scene.width, height: scene.height }
    const rects: Rect[] = []
    const byId = new Map<string, any>(scene.nodes.map((n: any) => [n.id, n]))
    for (const n of scene.nodes) {
      check(Number.isFinite(n.x) && Number.isFinite(n.y), "nonfinite center")
      points.set(n.id, [n.x, n.y])
      if (family === "circlepack") {
        inBounds(
          { x: n.x - n.r, y: n.y - n.r, width: 2 * n.r, height: 2 * n.r },
          bounds
        )
        const source = expected.find((i: any) => i.id === n.id)
        check(
          n.shape === "circle" && Math.abs(n.r ** 2 - source?.value) < epsilon,
          "circle area changed"
        )
      } else {
        const r = { x: n.left, y: n.top, width: n.width, height: n.height }
        rects.push(r)
        inBounds(r, bounds)
        check(
          n.shape === "rect" &&
            Math.abs(n.x - r.x - r.width / 2) < epsilon &&
            Math.abs(n.y - r.y - r.height / 2) < epsilon,
          "rectangle and center disagree"
        )
      }
    }
    pairs(rects, (a, b) => check(!overlap(a, b), "overlapping nodes"))
    if (family === "treemap") {
      check(
        input.width === scene.width && input.height === scene.height,
        "treemap viewport changed"
      )
      const total = expected.reduce((s: number, n: any) => s + n.value, 0)
      for (const n of expected) {
        const r = byId.get(n.id)
        if (!r) continue
        check(
          Math.abs(
            (r.width * r.height) / (input.width * input.height) -
              n.value / total
          ) < epsilon,
          "incorrect area encoding"
        )
      }
      gap =
        Math.max(
          ...rects.map((r) => Math.max(r.width / r.height, r.height / r.width))
        ) - 1
    } else if (family === "circlepack") {
      check(scene.width === input.width + 24, "packing width changed")
      pairs<any>(scene.nodes, (a, b) =>
        check(
          Math.hypot(a.x - b.x, a.y - b.y) + epsilon >=
            a.r + b.r + input.clearance,
          "disk clearance violation"
        )
      )
      // Integer shelf extent; every valid shelf arrangement must contain its largest item.
      gap =
        scene.height -
        24 -
        Math.max(...expected.map((n: any) => Math.ceil(2 * Math.sqrt(n.value))))
      for (const n of scene.nodes)
        inBounds(
          { x: n.x - n.r, y: n.y - n.r, width: 2 * n.r, height: 2 * n.r },
          { x: 12, y: 12, width: input.width, height: scene.height - 24 }
        )
    } else {
      identities(scene.edges, input.edges)
      const edges = new Map<string, any>(scene.edges.map((e: any) => [e.id, e]))
      for (const e of input.edges) {
        const m = edges.get(e.id)
        check(
          m?.source === e.source &&
            m?.target === e.target &&
            m?.value === e.value &&
            m?.width > 0 &&
            typeof m?.path === "string" &&
            m.path.length > 0,
          "missing or incorrect flow link"
        )
      }
      if (family === "circular") {
        const layer = new Map<string, number>(
          expected.map((n: any) => [n.id, n.layer])
        )
        const returns = input.edges.filter(
          (e: any) => layer.get(e.target)! <= layer.get(e.source)!
        )
        identities(output.routing.returns, returns)
        const loads = [...new Set(layer.values())].map((col) => {
          const active = returns.filter(
            (e: any) =>
              layer.get(e.target)! <= col && col <= layer.get(e.source)!
          )
          for (const e of active)
            check(
              ["top", "bottom"].includes(edges.get(e.id)?.side),
              "return side missing"
            )
          return {
            top: active.filter((e: any) => edges.get(e.id)?.side === "top")
              .length,
            bottom: active.filter(
              (e: any) => edges.get(e.id)?.side === "bottom"
            ).length
          }
        })
        gap =
          Math.max(...loads.flatMap((l) => [l.top, l.bottom])) -
          Math.ceil(Math.max(...loads.map((l) => l.top + l.bottom)) / 2)
      } else {
        pairs<any>(input.edges, (a, b) => {
          const [as, at, bs, bt] = [a.source, a.target, b.source, b.target].map(
            (id) => byId.get(id)
          )
          if (!as || !at || !bs || !bt) return
          const sameSpan =
            family === "process"
              ? a.startTime === b.startTime && a.endTime === b.endTime
              : as.x === bs.x && at.x === bt.x
          if (sameSpan && (as.y - bs.y) * (at.y - bt.y) < 0) gap++
        })
      }
    }
  }
  check(Number.isFinite(gap) && gap >= 0, "invalid objective gap")
  return { hardViolations, gap, points }
}

export function displacement(a: View, b: View) {
  let sum = 0
  for (const [id, start] of a.points) {
    const end = b.points.get(id)
    if (!end) throw Error("stable fixture mark disappeared: " + id)
    sum += Math.hypot(end[0] - start[0], end[1] - start[1])
  }
  return sum
}
