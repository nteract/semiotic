// One retained ledger drives all four panels. Accept a change only after
// every fresh chart and its record index have been staged together.
export function connectionHistory(container, charts, createLinkedDashboard) {
  const capacity = 4,
    scope = "freight"
  const locations = { Seattle: [-122, 47], Oakland: [-122, 38], Chicago: [-88, 42], Atlanta: [-84, 34] }
  const senders = ["Seattle", "Oakland"],
    destinations = ["Chicago", "Atlanta"]
  const tracked = "P17"
  const row = (id, source, target, value) => ({ id, source, target, value })
  const initial = [
    row(tracked, "Seattle", "Chicago", 8),
    row("P18", "Oakland", "Atlanta", 5),
    row("P19", "Seattle", "Atlanta", 12)
  ]
  const dashboard = createLinkedDashboard(container, { maxMountedCharts: 8 })
  const plot = { width: 300, height: 190 }
  const panels = [
    { id: "bars", label: "Crates by destination and sender" },
    { id: "flow", label: "Transfers in crates" },
    { id: "map", label: "Shipping routes" },
    { id: "tree", label: "Shipments by sender" }
  ]
  let rows = [],
    revision = 0,
    previous,
    links
  function stacks(data, revision) {
    const barTraces = []
    const rows = destinations.map((category) => ({
      id: category,
      values: senders.map((series) => {
        const inputs = data
          .filter((r) => r.target === category && r.source === series)
          .map(({ id: sourceId, value }) => ({ sourceId, value }))
        barTraces.push({ category, series, inputs, unit: "crates", aggregate: "sum", revision })
        return inputs.reduce((sum, r) => sum + r.value, 0)
      })
    }))
    return { rows, series: senders, barTraces }
  }
  async function draw(next) {
    const nodes = Object.keys(locations).map((id) => ({ id, layer: Number(destinations.includes(id)) }))
    const edition = await dashboard.replaceGrid(
      scope,
      panels,
      async (slot, { id }) => {
        const common = { plot, animation: false }
        if (id === "bars")
          return {
            chart: await charts.mountStackedBar(slot, {
              ...common,
              data: stacks(next, revision + 1)
            })
          }
        if (id === "flow")
          return {
            chart: await charts.mountSankey(slot, {
              ...common,
              nodes,
              edges: next,
              nodeLabels: true,
              edgeColorBy: "gradient"
            })
          }
        if (id === "map")
          return {
            chart: await charts.mountFlowMap(slot, {
              ...common,
              geo: {
                view: { center: [-103, 41], zoom: 2 },
                pointLabels: true,
                context: { points: Object.entries(locations).map(([id, position]) => ({ id, position })) }
              },
              data: next
            })
          }
        return {
          chart: await charts.mountTree(slot, {
            ...common,
            nodeLabels: true,
            nodes: [
              { id: "Crates" },
              ...senders.map((id) => ({ id, parent: "Crates" })),
              ...next.map(({ id, source: parent }) => ({ id, parent }))
            ]
          })
        }
      },
      { selection: false, minWidth: 320 }
    )
    rows = next
    revision++
    links = edition.links
    const reading = links.reading()
    const marks = {}
    if (rows.some((r) => r.id === tracked)) {
      links.pin({ view: "flow", id: "link:" + tracked })
      for (const { id } of panels) {
        const page = await reading.page(id, 0, 32)
        if (!page) throw Error("This dashboard has changed")
        const candidates = page.table.rows.filter((r) => reading.members(id, r.id)?.includes(tracked))
        // Ancestors and incident nodes also include P17. Only its own
        // edge and leaf locate the transfer, never the first such match.
        const mark =
          id === "bars"
            ? candidates[0]
            : candidates.find((r) => r.id === (id === "flow" ? "link:" : "") + tracked)
        if (!mark?.shape || (id === "bars" && candidates.length !== 1))
          throw Error("Ambiguous shipment in " + id)
        const { x, y, width = 0, height = 0 } = mark.shape
        const center = [x + width / 2, y + height / 2]
        const last = previous?.[id]?.center
        marks[id] = {
          mark: mark.id,
          center,
          members: [...reading.members(id, mark.id)],
          distance: last ? Math.hypot(center[0] - last[0], center[1] - last[1]) : null
        }
      }
    }
    if (!reading.isCurrent()) throw Error("Stale movement reading")
    previous = marks
    return { revision, rows: structuredClone(rows), marks, pin: links.checkpoint().pin }
  }
  return {
    start() {
      previous = undefined
      return draw(initial)
    },
    correct() {
      if (!rows.some((r) => r.id === tracked)) throw Error("Shipment has left the retained ledger")
      return draw(rows.map((r) => (r.id === tracked ? { ...r, source: "Oakland", value: 11 } : r)))
    },
    append() {
      const n = Number(rows.at(-1).id.slice(1)) + 1
      return draw([...rows, row("P" + n, "Seattle", "Chicago", 6)].slice(-capacity))
    },
    dispose: dashboard.dispose
  }
}
