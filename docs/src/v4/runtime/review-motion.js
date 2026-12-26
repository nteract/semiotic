import { valueView } from "@semiotic-experiment/chart-feeds/framework"

const mix = (a, b, t) => a + (b - a) * t

function centers(snapshot) {
  return snapshot.marks.filter(mark => mark.id.startsWith("node:")).map(({ id, box }) => ({
    id: id.slice(5), x: box.left + box.width / 2, y: box.top + box.height / 2
  }))
}

function network(chart, from, to) {
  const { width, height } = to.plot
  const start = from && centers(chart.reset(from.data))
  const end = centers(chart.reset(to.data))
  const old = new Map(start?.map(point => [point.id, point]))
  // The arc layout keeps its node order. Carry the changing destination
  // along the old-to-new route, even when the two layouts coincide.
  const before = from?.data.edges.find(edge => edge.id === "books")
  const after = to.data.edges.find(edge => edge.id === "books")
  return t => {
    if (t === 1) return chart.unpin()
    chart.pin(end.map(({ id, x, y }) => {
      const origin = old.get(id === after?.target ? before?.target : id)
      return { id, x: mix(origin?.x ?? width / 2, x, t),
        y: mix(origin?.y ?? height / 2, y, t) - (before && id === after.target ? 36 * Math.sin(t * Math.PI) : 0) }
    }))
  }
}

// Interpolate this comparison's numeric fields by stable row ID. Always
// restore the exact supplied values and release any presentation-only pins.
function frames(chart, live, previous) {
  const from = previous?.request, to = live.request
  if (live.kind === "network" && to.directed) return network(chart, from, to)
  if (!from) return
  if (live.prepare === "valueView") return t => chart.reset(valueView({ ...to,
    value: Math.round(mix(from.value, to.value, t)) }).request.data)
  if (live.kind !== "candlestick" && live.kind !== "area") return
  const old = new Map(from.data.rows.map(row => [row.id, row]))
  return t => chart.reset(t === 1 ? to.data : { ...to.data, rows: to.data.rows.map(row => {
    const a = old.get(row.id)
    if (row.values) return { ...row, values: row.values.map((v, i) => mix(a.values[i], v, t)) }
    const next = { ...row }
    for (const key of ["open", "close", "low", "high"]) if (key in row) next[key] = mix(a[key], row[key], t)
    return next
  }) })
}

export function reviewMotion(host, chart, live, previous, done, failed) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    done()
    return
  }
  const paint = frames(chart, live, previous)
  if (!paint) {
    if (!previous && live.kind === "candlestick") {
      const reveal = host.querySelector("canvas")?.animate([
        { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }
      ], { duration: 540, easing: "ease-out" })
      if (reveal) {
        reveal.onfinish = done
        return () => reveal.cancel()
      }
    }
    done()
    return
  }
  const start = performance.now()
  let frame
  function tick(now) {
    try {
      const t = Math.min(1, Math.max(0, (now - start) / 700))
      paint(t * t * (3 - 2 * t))
      if (t === 1) done()
      else frame = requestAnimationFrame(tick)
    } catch (error) { failed(error) }
  }
  tick(start)
  return () => cancelAnimationFrame(frame)
}
