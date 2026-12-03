import type { Family, Request } from "./fixtures.mts"

// Measure reading order from the actual positions. Each crossing involves four
// distinct endpoints, so alternating positions can be counted pairwise.
export function otherNetwork(
  family: Family,
  input: Request,
  output: Request,
  check: (p: boolean, why: string) => void,
  points: Map<string, [number, number]>
) {
  const { nodes, edges, width, height } = output.scene
  const ranks = new Map<string, number>()
  const positions = nodes.map((n: any) => {
    const { x, y, r } = n
    points.set(n.id, [x, y])
    check(
      [x, y, width, height].every(Number.isFinite) &&
        x >= 0 &&
        x <= width &&
        y >= 0 &&
        y <= height,
      "invalid mark center"
    )
    if (family === "chord") {
      check(
        n.shape === "arc" &&
          n.endAngle > n.startAngle &&
          Number.isFinite(n.endAngle) &&
          typeof n.path === "string" &&
          n.path.length > 0,
        "missing chord sector"
      )
    } else if (family === "partition") {
      check(
        n.shape === "rect" &&
          n.width > 0 &&
          n.height > 0 &&
          n.left >= 0 &&
          n.top >= 0 &&
          n.left + n.width <= width + 1e-6 &&
          n.top + n.height <= height + 1e-6,
        "invalid partition rectangle"
      )
    } else {
      const pad =
        family === "force" || family === "orbit" ? (input.padding ?? 12) : 0
      check(
        n.shape === "circle" &&
          r > 0 &&
          x >= r + pad &&
          x <= width - r - pad &&
          y >= r + pad &&
          y <= height - r - pad,
        "disk clipped at border"
      )
    }
    return n
  })
  const ids = new Set(positions.map((n: any) => n.id))
  check(
    ids.size === input.nodes.length &&
      ids.size === nodes.length &&
      input.nodes.every((n: any) => ids.has(n.id)),
    "missing, duplicate or unexpected nodes"
  )
  for (let i = 0; i < nodes.length; i++)
    for (const b of nodes.slice(i + 1)) {
      const a = nodes[i]
      if (family === "chord")
        check(
          a.endAngle <= b.startAngle || b.endAngle <= a.startAngle,
          "overlapping chord sectors"
        )
      else if (family === "partition")
        check(
          a.left + a.width <= b.left + 1e-7 ||
            b.left + b.width <= a.left + 1e-7 ||
            a.top + a.height <= b.top + 1e-7 ||
            b.top + b.height <= a.top + 1e-7,
          "overlapping partition nodes"
        )
      else
        check(
          Math.hypot(a.x - b.x, a.y - b.y) >=
            a.r + b.r + (input.padding ?? (family === "orbit" ? 12 : 0)),
          "disk clearance violation"
        )
    }
  const tree = ["tree", "cluster", "orbit", "partition"].includes(family)
  const visibleRecordIds = new Set()
  for (const e of edges) {
    check(
      typeof e.path === "string" &&
        e.path.length > 0 &&
        ids.has(e.source) &&
        ids.has(e.target),
      "missing edge geometry or endpoint"
    )
    for (const record of e.records) {
      if (!tree) {
        const original = input.edges.find((l: any) => l.id === record.id)
        check(
          original?.source === record.source &&
            original?.target === record.target &&
            original?.value === record.value,
          "edge record changed"
        )
      }
      visibleRecordIds.add(record.id)
    }
  }
  if (tree) {
    if (family !== "partition")
      for (const n of input.nodes.filter((n: any) => n.parent))
        check(
          edges.some((e: any) => e.source === n.parent && e.target === n.id),
          "missing hierarchy link"
        )
  } else
    check(
      input.edges.every((e: any) => visibleRecordIds.has(e.id)),
      "missing data link"
    )
  if (family === "force" || family === "orbit") {
    // The discrete optimization domain only admits uniform enlargement of a 600×400 viewport.
    check(
      width >= 600 && Math.abs(width / 600 - height / 400) < 1e-6,
      "invalid fitting scale"
    )
    return width / 600 - 1
  }
  const along = (n: any) =>
    family === "matrix"
      ? n.y
      : family === "chord"
        ? n.startAngle
        : family === "radial"
          ? Math.atan2(n.y - height / 2, n.x - width / 2)
          : n.x
  positions
    .sort((a: any, b: any) => along(a) - along(b))
    .forEach((n: any, i: number) => ranks.set(n.id, i))
  if (tree) {
    const leaves = positions.filter((n: any) =>
      input.nodes.some((i: any) => i.id === n.id && i.parent)
    )
    const group = new Map<string, string>(
      input.nodes.map((n: any) => [n.id, n.group])
    )
    const switches = leaves.filter(
      (n: any, i: number) =>
        i !== 0 && group.get(n.id) !== group.get(leaves[i - 1].id)
    ).length
    // At least k-1 changes are necessary to visit k distinct named classes.
    return (
      switches - (new Set(leaves.map((n: any) => group.get(n.id))).size - 1)
    )
  }
  const intervals: [number, number][] = []
  const seen = new Set()
  let spanExcess = 0
  for (const e of input.edges) {
    const a = ranks.get(e.source)!,
      b = ranks.get(e.target)!
    if (a === b) continue
    const key = Math.min(a, b) + "/" + Math.max(a, b)
    if (family === "chord" && seen.has(key)) continue
    seen.add(key)
    intervals.push([Math.min(a, b), Math.max(a, b)])
    spanExcess += e.value * (Math.abs(a - b) - 1)
  }
  if (family === "matrix") return spanExcess
  let crossings = 0
  intervals.forEach(([a, b], i) =>
    intervals.slice(i + 1).forEach(([c, d]) => {
      if ((a < c && c < b && b < d) || (c < a && a < d && d < b)) crossings++
    })
  )
  return crossings
}
