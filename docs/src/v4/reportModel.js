export function countStates(charts, checks) {
  const counts = { met: 0, limited: 0, gap: 0, unknown: 0, na: 0, applicable: 0 }
  for (const chart of charts) {
    for (const { id } of checks) {
      const { state } = chart.outcomes[id]
      counts[state]++
      if (state !== "na") counts.applicable++
    }
  }
  return counts
}

// A baseline is an untrusted local file. Only read known status keys, never
// render its labels, paths or evidence. Ignore new, retired or rewritten tests.
export function compareReports(current, previous) {
  if (previous?.version !== current.version) throw Error("Choose a snapshot with the same report version.")
  function index(rows) {
    if (!Array.isArray(rows) || !rows.length) throw Error("Missing report entries.")
    const byId = new Map()
    for (const row of rows) {
      if (!row?.id || typeof row.id !== "string" || byId.has(row.id)) throw Error("Invalid or duplicate report ID.")
      byId.set(row.id, row)
    }
    return byId
  }
  const oldCharts = index(previous.charts)
  const checks = index(Array.from(index(previous.groups).values()).flatMap(g => g.checks))
  const common = current.groups.flatMap(g => g.checks).filter(c => checks.get(c.id)?.question === c.question)
  let compared = 0
  const changes = new Map()
  for (const chart of current.charts) {
    const old = oldCharts.get(chart.id)
    if (!old) continue
    for (const { id } of common) {
      const before = old.outcomes?.[id]?.state
      if (typeof before !== "string" || !Object.hasOwn(current.states, before)) throw Error("Invalid or missing rating.")
      compared++
      if (chart.outcomes[id].state === before) continue
      if (!changes.has(chart.id)) changes.set(chart.id, new Map())
      changes.get(chart.id).set(id, before)
    }
  }
  if (!compared) throw Error("These reports have no matching chart and question pairs.")
  return { compared, changes }
}

export function reportRows(charts, checks, params, changes) {
  const q = (params.get("q") || "").toLowerCase().trim()
  const family = params.get("family")
  const surface = params.get("surface")
  const frame = params.get("frame")
  const state = params.get("state")
  return charts.filter(chart =>
    (!q || [chart.title, chart.component, chart.mount, chart.adapterName, ...chart.v3Names, ...chart.tasks].join(" ").toLowerCase().includes(q)) &&
    (!family || chart.family === family) &&
    (!surface || chart.surface === surface) &&
    (!frame || chart.layers.some(l => l.frame === frame)) &&
    checks.some(c => (!state || chart.outcomes[c.id].state === state) && (!changes || changes.get(chart.id)?.has(c.id)))
  )
}
