// Reader examples exercise the same hosts as the compact regression fixtures.
// Keep every native source executable independently of the browser adapter.
import { feature } from "topojson-client"
import atlas from "world-atlas/countries-110m.json" with { type: "json" }
import { geoAreas } from "../../experiments/semiotic-4/packages/layout-feed/geo-data.mjs"
import { comparisons } from "../../experiments/semiotic-4/scripts/review-chart-requests.mjs"

const plot = { width: 480, height: 276 }
const theme = { version: 1, marks: { bar: { cornerRadius: 5 } } }
const measured = rows => rows.map(([id, value]) => ({ id, value }))
const review = id => comparisons.find(row => row.id === id).source
const matrix = (series, values) => ({ series, rows: values.map((v, i) =>
  ({ id: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"][i], values: v })) })
const graph = (names, links, layered = false) => ({
  nodes: names.map((id, layer) => layered ? { id, layer } : { id }),
  edges: links.map(([a, b, value], i) => ({ id: "route-" + i, source: names[a], target: names[b], value }))
})

function map(chart) {
  const scores = { Sweden: 83, Finland: 91, Estonia: 73, Latvia: 86, Lithuania: 78, Poland: 80, Denmark: 76 }
  const land = feature(atlas, atlas.objects.countries)
  land.features = land.features.filter(f => Object.hasOwn(scores, f.properties.name))
  const areas = geoAreas(land).map(a => ({ ...a, id: a.label }))
  const points = [["Stockholm", 18.07, 59.33, 760], ["Helsinki", 24.94, 60.17, 645], ["Tallinn", 24.75, 59.44, 430],
    ["Riga", 24.1, 56.95, 320], ["Gdańsk", 18.65, 54.35, 180], ["Klaipėda", 21.14, 55.71, 170], ["Visby", 18.3, 57.64, 250]]
    .map(([id, lon, lat, value]) => ({ id, lon, lat, value }))
  const lines = [[0, 1, 115], [0, 2, 210], [2, 1, 160], [0, 3, 128], [0, 6, 102], [6, 4, 80], [6, 5, 56], [3, 2, 70]]
    .map(([a, b, value], i) => ({ id: "F" + (i + 1), from: points[a].id, to: points[b].id, value }))
  const view = { center: [21.3, 57.65], zoom: 4.75 }
  const base = { version: 1, chart, plot: { width: 520, height: 340 } }
  if (chart === "choropleth") return { ...base, title: "On-time ferries (%)", geo: { view },
    data: areas.map(area => ({ ...area, value: scores[area.id] })) }
  if (chart === "proportional-symbol-map") return { ...base, title: "Daily boardings", data: points, geo: { view, pointLabels: true, context: { areas } } }
  if (chart === "flow-map") return { ...base, title: "Passengers by crossing", data: lines,
    geo: { view, pointLabels: true, context: { areas, points: points.map(({ value, ...port }) => port) } } }
  return { ...base, title: "Baltic ferries", view, pointLabels: true, graticule: true, data: { areas, points, lines } }
}

function hierarchy(kind) {
  const nodes = [{ id: "Library" }], styleRules = []
  const sections = [["Fiction", "#25768a", "Mystery", "Classics", "Poetry", "Drama", "Fantasy", "Romance"],
    ["Science", "#d37637", "Space", "Earth", "Medicine", "Biology", "Energy"],
    ["Arts", "#7758a8", "Painting", "Cinema", "Dance", "Music", "Theatre", "Design"],
    ["Travel", "#378157", "Europe", "Americas", "Asia", "Africa"]]
  for (const [parent, fill, ...titles] of sections) {
    nodes.push({ id: parent, parent: "Library" })
    if (kind === "circlepack") styleRules.push({ when: { field: "id", eq: parent },
      style: { fill: "#ffffff", stroke: fill, strokeWidth: 1.5 } })
    titles.forEach((title, i) => {
      const short = { Mystery: "Noir", Space: "Mars", Painting: "Ink", Europe: "Rome" }
      const id = kind === "circlepack" ? short[title] ?? title : title
      nodes.push({ id, parent, value: [36, 21, 15, 11, 6, 4][i] })
      styleRules.push({ when: { field: "id", eq: id }, style: { fill, stroke: "#ffffff", strokeWidth: 2 } })
    })
  }
  return { kind, nodes, styleRules, nodeLabels: true, plot: { width: 480, height: kind === "circlepack" ? 420 : 370 }, title: "Books by section" }
}

function catalogBranches(kind) {
  const nodes = [{ id: "Library" }]
  for (const [parent, ...children] of [["Fiction", "Drama", "Poetry", "Fantasy"],
    ["Science", "Space", "Biology"], ["Travel", "Asia", "Europe"], ["Arts"]]) {
    nodes.push({ id: parent, parent: "Library" })
    for (const id of children) nodes.push({ id, parent })
  }
  return { kind, nodes, nodeLabels: true, colorByDepth: true, plot: { width: 520, height: 392 }, title: "Library catalog" }
}

const dollars = { currency: "USD" }

function baskets(updated) {
  const x = { start: 0, step: 5, bins: 14 }
  const counts = updated ? [1, 2, 4, 7, 12, 15, 16, 24, 29, 21, 13, 9, 5, 3]
    : [1, 3, 8, 14, 23, 29, 25, 18, 14, 12, 7, 3, 3, 1]
  const data = counts.flatMap((count, i) => Array.from({ length: count }, (_, j) => ({ paid: i * 5 + j % 5 })))
  const bins = { chart: "histogram", xField: "paid", x }
  return { source: { ...bins, data }, view: { ...bins, plot, title: "Bookshop orders", units: { x: dollars } } }
}

function sales(updated) {
  const x = { start: Date.UTC(2026, 11, 14), step: 86400000, bins: 7 }
  const y = { categories: ["East", "West", "North", "South", "Central"] }
  const data = y.categories.flatMap((shop, row) => Array.from({ length: x.bins }, (_, i) => ({
    day: x.start + i * x.step, shop,
    paid: 25 + Math.round(900 * Math.exp(-((i - row - 1) ** 2 + (row - (updated ? 3 : 1)) ** 2) / 4))
  })))
  const bins = { chart: "heatmap", x, y, xField: "day", yField: "shop", valueField: "paid", aggregation: "sum" }
  return { source: { ...bins, data }, legend: true, view: { ...bins, plot, title: "Daily sales by shop",
    units: { x: { time: "utc" }, value: dollars } } }
}

function balance(base, updated) {
  const steps = [["Start", 115], ["Sales", updated ? 96 : 62], ["Returns", updated ? -12 : -19],
    ["Rent", -32], ["Wages", -44], ["Fees", -11], ["Credit", 27]]
  return { source: { ...base.source, plot, gap: 13, data: measured(steps).map((row, time) => ({ ...row, time })) },
    view: { ...base.view, plot, title: "Shop balance", units: { value: dollars }, connectors: true } }
}

function samples(component, base) {
  const solver = (data, title, options) => ({ ...base, plot, title, data, ...options })
  switch (component) {
    case "RadarChart": return [{ ...base, styleRules: base.data.rows.map(({ id }, i) => ({
      when: { field: "id", eq: id },
      style: { fillOpacity: 0.16, stroke: ["#267582", "#1f7a4d"][i], strokeWidth: 2 }
    })) }]
    case "CandlestickChart": {
      const sample = comparisons.find(row => row.id === "sessions")
      return [sample.source, sample.question, sample.updated.source]
    }
    case "AreaChart": {
      const frame = end => solver(matrix(["Copies"], [[15], [32], [28], [36], [24], [end], [end - 10], [43]]), "Print run (thousands)")
      return [frame(31), "Which month peaks after the revised figures arrive?", frame(56)]
    }
    case "BumpChart": return [solver(matrix(["Oak", "Elm", "Ash", "Pine", "Fir"],
      [[8, 6, 5, 4, 2], [7, 8, 3, 6, 4], [5, 9, 2, 7, 6], [4, 7, 1, 8, 9],
        [6, 3, 4, 9, 7], [5, 2, 8, 7, 9], [7, 4, 9, 8, 3], [9, 6, 8, 7, 5]]), "Monthly sales rank")]
    case "GroupedBarChart": {
      const frame = rows => solver({ ...matrix(["Bike", "Van", "Rail"], rows), groupPadding: 0.16 }, "Shipments", { theme })
      return [frame([[12, 22, 15], [18, 19, 11], [23, 15, 8], [29, 16, 19]]),
        "Which delivery method takes the lead in April after the update?",
        frame([[15, 21, 13], [21, 10, 19], [18, 16, 25], [16, 22, 29]])]
    }
    case "LikertChart": return [review("survey")]
    case "QuadrantChart": {
      const sample = comparisons.find(row => row.id === "priorities")
      return [sample.source, sample.question, sample.updated.source]
    }
    case "ViolinPlot": {
      const { ridge, ...data } = review("ridges").data
      return [solver(data, "Wait by shift (minutes)"), "Compare the middle half of each distribution with its tails."]
    }
    case "GaugeChart": {
      const frame = value => solver({
        rows: measured([["Occupied", value]]), domain: [0, 100],
        sweep: 240, arcWidth: 0.24, cornerRadius: 20, centerLabel: "Occupied (%)",
        annotations: [
          { value: 0, label: "0%" }, { value: 50, label: "50%" },
          { value: 80, label: "Limit 80%", type: "needle", color: "#ad481d" },
          { value: 100, label: "100%" }
        ]
      }, "Occupancy (%)", {
        theme: { version: 1, colors: { neutral: "#d9e3e6", categorical: ["#d9e3e6", "#16766f"] } }
      })
      return [frame(72), "Compare the needle with the dashed 80% limit. Show the afternoon update to see occupancy change.", frame(38)]
    }
    case "FunnelChart": {
      const frame = orientation => solver({ orientation, rows: measured([["Visit", 1230], ["Browse", 986], ["Cart", 570], ["Checkout", 318], ["Order", 247]]) }, "Shop visits", { theme })
      return [frame("horizontal"), "Follow visitors down the steps, then switch to vertical bars to compare losses between stages.", frame("vertical")]
    }
    case "MotifBraidChart": return [solver(["ABCDF", "ABCDF", "ABCEF", "ABCEF", "ABCDF", "ABDEF", "ABDEF", "ACDEF", "ACDEF", "ACBDF", "ACBEF", "ABCEF"]
      .map((path, i) => ({ id: "Trip " + (i + 1), states: [...path].map(letter => ({ A: "Entry", B: "Maps", C: "Prints", D: "Books", E: "Cards", F: "Exit" })[letter]) })),
    "Paths through a shop"), "Which visits share a sequence of stops before splitting up?"]
    case "WordCloud": return [solver(["harbor", "ferry", "quay", "port", "tide", "boats", "pier", "breeze", "coast", "bay", "sail", "sea"].map((text, i) => {
      const fontSize = 46
      return { id: text, text, width: Math.ceil(text.length * fontSize * 0.53), height: Math.ceil(fontSize * .78), fontSize, weight: 16 - i }
    }), "Port stories")]
    case "ChoroplethMap": case "GeoFrame": case "FlowMap": case "ProportionalSymbolMap": {
      const first = map(base.chart)
      const changed = rows => rows.map((row, i) => ({ ...row, value: rows[rows.length - 1 - i].value }))
      const data = component === "GeoFrame" ? { ...first.data, points: changed(first.data.points), lines: changed(first.data.lines) }
        : changed(first.data)
      return [first, "Illustrative ferry data on a Natural Earth basemap. Compare the Baltic ports and regions before and after the update.",
        { ...first, data }]
    }
    case "TreeDiagram": {
      const tree = { ...catalogBranches("tree"), edgeStyle: "curve" }
      return [{ ...tree, orientation: "horizontal", branchPlacement: "centered" },
        "Compare the depth of Arts and Drama. Update to a radial cluster with all leaves on the outer ring.",
        { ...tree, kind: "cluster", orientation: "radial", branchPlacement: "shortest-horizontal" }]
    }
    case "OrbitDiagram": {
      const orbit = catalogBranches("orbit")
      return [orbit, "Follow a branch from Library to Fiction and its books. Update to add two subjects under Arts.",
        { ...orbit, nodes: [...orbit.nodes, { id: "Music", parent: "Arts" }, { id: "Dance", parent: "Arts" }] }]
    }
    case "Treemap": case "CirclePack": {
      const books = hierarchy(base.kind)
      return [books, "Compare Fiction and Science. Update after a large donation to the science collection.",
        { ...books, nodes: books.nodes.map(row => row.parent === "Science" ? { ...row, value: row.value * 3 } : row) }]
    }
    case "ChordDiagram": {
      const trade = { ...base, plot: { width: 500, height: 380 }, theme: "light", nodeLabels: true,
      ...graph(["Print", "Bind", "Pack", "Ship", "Trade"], [[0, 1, 18], [1, 2, 13], [2, 3, 17], [3, 4, 13], [4, 0, 16], [0, 2, 9], [1, 3, 12], [2, 4, 9]]
        .flatMap(([a,b,n]) => [[a,b,n],[b,a,n-2]])) }
      return [{ ...trade, padAngle: 0.04, groupWidth: 18 }, "Hover a ribbon to compare both directions. Update to widen the groups and gaps.",
        { ...trade, padAngle: 0.12, groupWidth: 36 }]
    }
    case "SankeyDiagram": {
      const frame = routing => ({ ...base, plot: { width: 520, height: 340 }, routing, nodeLabels: true, theme: "light",
        ...graph(["Intake", "Press", "Review", "Ship"], [[0,1,46],[1,2,38],[2,3,32],[2,1,8],[3,0,4]], true) })
      return [frame({}), "Trace both returns. Update to read top to bottom, color by destination and follow the fading ends of the second return.",
        { ...frame({ maxFullLinks: 1 }), orientation: "vertical", edgeColorBy: "target" }]
    }
    case "Histogram": return [baskets(false), "Which five-dollar range has the most orders? Update to compare the next week.", baskets(true)]
    case "Heatmap": return [sales(false), "Which shop has the strongest day? Update to see how the peak changes after a correction.", sales(true)]
    case "WaterfallChart": return [balance(base, false),
      "Follow each credit or expense to the closing balance. Update to see the effect of revised sales and returns.", balance(base, true)]
    case "LineChart": return [{ ...base, plot, rows: [13, 17, 15, 23, 24, 21, 30, 37, 32, 46, 51].map((y, i) => ({ id: String(2015+i), x: 2015+i, y })) }, "Annual circulation in thousands, 2015–2025."]
    case "ConnectedScatterplot": return [{ ...base, plot, direction: true, rows: [[12,8],[17,16],[23,18],[26,13],[21,10],[16,12],[18,21],[24,24],[32,18]]
      .map(([x,y], i) => ({ id: String(2017+i), x, y })) }, "Follow supply (x) and demand (y) from the thin purple start to the thick yellow end."]
    case "Plot": return [{ version: 1, chart: "plot", plot, title: "Read vs. completed (%)",
      data: [[7,13],[26,17],[24,33],[32,30],[44,51],[63,57],[68,82],[83,73],[90,95]].map(([x,y], i) => ({ id: "Chapter " + (i+1), x, y })) },
    "Plot is the low-level x/y drawing API. Here each point compares the percentages of readers who opened a chapter (x) and finished its exercise (y)."]
    default: return [base]
  }
}

export function explorer(component, base, live, enqueue) {
  const [source, question, update] = samples(component, base)
  function edition(source) {
    let request = live?.request
    if (source !== base && live) {
      const { version, chart, kind, ...options } = source
      if (chart === "plot") request = { ...options, radius: 6, axes: {
        x: { extent: [0,100], label: "Opened (%)" }, y: { extent: [0,100], label: "Finished (%)" }
      } }
      else if (kind === "cluster") request = { ...options, layout: "cluster" }
      else if (version === 1 || kind) request = options
      else if (source.rows) request = { data: source.rows, plot: source.plot, ...(source.direction && { direction: true }) }
      else {
        const { chart, ...settings } = { ...source.source, ...source.view }
        request = source.legend === undefined ? settings : { ...settings, legend: source.legend }
      }
    }
    const transition = Boolean(live && update && ["AreaChart", "GroupedBarChart", "GaugeChart", "CandlestickChart",
      "Histogram", "Heatmap", "WaterfallChart",
      "QuadrantChart", "ChoroplethMap", "GeoFrame", "FlowMap", "ProportionalSymbolMap"].includes(component))
    if (transition) request = { ...request, animation: { transition: { durationMs: 700, easing: "easeInOut" } } }
    return { component, transition, live: live && { ...live, request }, source, image: source && enqueue(component, source) }
  }
  return { ...edition(source), question, updated: update && edition(update) }
}
