// The ink is a line with a diamond at the audited reading. The target is
// the whole compact box, including the white space beside the line.
export async function annotatedTrend(
  parent,
  container,
  { trendView, mountPlot },
  renderer = "canvas",
  onActivate
) {
  const trend = trendView({
    id: "dock",
    label: "Dock throughput",
    unit: "crates",
    xLabel: "Hour",
    note: { id: "h3", text: "Second shift" },
    data: [8, 11, 7, 16, 13, 20].map((y, x) => ({ id: "h" + x, x, y })),
    symbol(_, { x, y, small, annotated }) {
      const r = small ? 5 : 7
      return annotated
        ? {
            shape: "path",
            closed: true,
            fill: "#bf4b17",
            stroke: "surface",
            points: [
              [x - r, y],
              [x, y - r],
              [x + r, y],
              [x, y + r]
            ]
          }
        : { shape: "point", x, y, radius: small ? 2 : 3, fill: "series" }
    }
  })
  const data = [{ id: trend.id, label: trend.label, members: trend.members, x: 5, y: 20 }]
  const request = {
    title: "Latest hour at the dock",
    plot: { width: 280, height: 88 },
    data,
    axes: false,
    label: "label",
    members: "members",
    animation: false,
    mark: (_, { x, y }) => trend.mark({ x, y, width: 242, height: 68 })
  }
  const origin = await mountPlot(parent, request, { renderer, onActivate })
  let detail
  return {
    origin,
    trend,
    request,
    async open() {
      origin.select(trend.id)
      detail = await trend.open(container, origin, { renderer })
      return detail.chart
    },
    back() {
      return detail.back()
    },
    dispose() {
      detail?.chart.dispose()
      origin.dispose()
    }
  }
}
