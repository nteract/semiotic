import routes from "./routes.json" with { type: "json" }

// Both charts read one revision. Sum by name so reordering or splitting a
// delivery cannot move it into a different stack.
export function shipments(corrected: boolean) {
  const edges = routes.map(({ id, source, target, before, after }) =>
    ({ id, source, target, value: corrected ? after : before }))
  const series = [...new Set(edges.map(edge => edge.source))]
  const branches = [...new Set(edges.map(edge => edge.target))]
  const nodes = [...series, ...branches].map(id => ({ id }))
  const rows = branches.map(id => ({
    id, values: series.map(name => edges.reduce((total, edge) =>
      total + (edge.target === id && edge.source === name ? edge.value : 0), 0))
  }))
  const plot = { width: 288, height: 184 }
  const categorical = ["#267582", "#a65427", "#477432", "#923e75"]
  const theme = { version: 1 as const, colors: { categorical } }
  return {
    key: nodes.map(({ id }, i) => ({ id, color: categorical[i] })),
    flow: { plot, data: { nodes, edges }, theme },
    bars: { plot, data: { series, rows }, theme }
  }
}
