// The same two editions feed the handbook, native consumer checks and browser
// gallery. Keep the units, observations and IDs visible in the downloadable JSON.
import recipes from "../fixtures/physics/review.json" with { type: "json" }
import { settledView } from "../packages/layout-feed/settled-view.mjs"

const plot = { width: 420, height: 228 }
const graph = updated => ({
  nodeLabels: true, directed: true,
  nodes: ["Mill", "Dock", "Press", "Bind", "Shop", "Depot"].map(id => ({ id })),
  edges: [
    ["paper", "Mill", "Press", 9], ["ink", "Dock", "Press", 4],
    ["sheets", "Press", "Bind", 8], ["books", "Bind", updated ? "Depot" : "Shop", 6],
    ["stock", "Depot", "Shop", 3], ["returns", "Depot", "Mill", 2],
    ["proofs", "Bind", "Press", 3], ["recheck", "Dock", "Dock", 4]
  ].map(([id, source, target, value]) => ({ id, source, target, value }))
})

function solver(component, chart, title, data) {
  return { component, source: { version: 1, chart, title, plot, data } }
}
function sample(id, label, question, frame) {
  return { id, label, question, ...frame(false), updated: frame(true) }
}

const sessions = revised => [
  ["Mon", 1, 18, 24, 14, 21], ["Tue", 2, 21, 26, 18, 19],
  ["Wed", 3, 19, 22, 16, 19], ["Thu", 4, 19, 25, 15, revised ? 17 : 23],
  ["Fri", 5, 20, 24, 14, 16]
].map(([id, x, open, high, low, close]) => ({ id, x, open, high, low, close }))

const waits = updated => ({
  orientation: "horizontal", valueExtent: [0, 50],
  groups: [
    ["Early", [3, 4, 4, 5, 6, 7, 8, 9, updated ? 10 : 46]],
    ["Noon", [12, 13, 14, 15, 16, 17, 18, 19, 20]],
    ["Late", [9, 10, 10, 11, 12, 28, 30, 30, 31]]
  ].map(([id, values]) => ({ id, samples: values.map((value, i) => ({ value, id: id + "-" + (i + 1) })) }))
})

export const comparisons = [
  ...["force", "arc", "radial"].map(kind => sample(kind, ({
    force: "Force network", arc: "Arc diagram", radial: "Radial network"
  })[kind], "Follow the books leaving Bind. Where do they go in each edition? Look for the loop at Dock and compare the two directions between Press and Bind.",
  updated => ({ component: kind === "force" ? "ForceDirectedGraph" : "Network",
    source: { kind, title: "Book deliveries", ...graph(updated) } }))),
  sample("sessions", "Candles · fixed width", "Which session ended where it opened? Which session changes direction after the correction?",
    updated => solver("CandlestickChart", "candlestick", "Five trading sessions", { bodyWidth: 18, rows: sessions(updated) })),
  sample("intervals", "High–low intervals", "Which day had no temperature change? What happens to the widest range after the correction?",
    updated => solver("CandlestickChart", "candlestick", "Daily temperature range (°C)", {
      rows: [[1, 8], [2, 5], [4, 4], [2, updated ? 6 : 12], [-2, 4]].map(([low, high], i) =>
        ({ id: ["Mon", "Tue", "Wed", "Thu", "Fri"][i], x: i + 1, low, high }))
    })),
  sample("priorities", "Quadrants · named regions", "Effort runs left to right and benefit runs bottom to top. Which proposal would you start with? Check the revised estimates.",
    updated => solver("QuadrantChart", "quadrant", "Effort and benefit", {
      pointRadius: 7, centerLines: true, threshold: [5, 5],
      quadrants: { topLeft: "Start", topRight: "Plan", bottomLeft: "Later", bottomRight: "Revisit" },
      rows: [["Intake", 2, 7], ["Index", updated ? 3 : 7, 9], ["Print", 8, 4], ["Audit", 4, 2], ["Ship", 5, 5]]
        .map(([id, x, y]) => ({ id, x, y }))
    })),
  sample("ridges", "Ridgeline · quartiles", "Which shift appears to have two typical waits? Compare the shape with the box plot of the same observations.",
    updated => solver("ViolinPlot", "violin", "Wait by shift (minutes)", { ...waits(updated), ridge: 1.35, showIQR: true, bandwidth: 2, bins: 64 })),
  sample("boxes", "Box plot · outliers", "Which shift has an unusual wait? After the correction, did the middle of that shift move?",
    updated => solver("BoxPlot", "box", "Wait by shift (minutes)", { ...waits(updated), inset: 6, showOutliers: true, outlierRadius: 4 })),
  sample("shares", "Stacked bars · shares", "Which branch sends the biggest share by bike? Does it also send the most by bike? Click Bike in the legend to lock the highlight. Press Escape in the legend to clear it.",
    updated => solver("StackedBarChart", "stacked-bar", "Share of shipments", {
      series: ["Bike", "Van", "Rail"], orientation: "horizontal", normalize: true,
      rows: [{ id: "North", values: [8, 1, 1] }, { id: "East", values: [24, 48, 8] }, { id: "West", values: [updated ? 33 : 12, 5, 2] }]
    })),
  sample("survey", "Likert · neutral responses", "Where is agreement strongest? How does your answer change when the late votes arrive?",
    updated => solver("LikertChart", "likert", "Staff survey", {
      series: ["Strongly disagree", "Disagree", "Weakly disagree", "Neutral", "Weakly agree", "Agree", "Strongly agree"], normalize: true,
      rows: [{ id: "Hours", values: [2, 4, 1, 4, 2, 5, 8] }, { id: "Travel", values: [3, 5, 4, 8, 2, 5, 2] }, { id: "Pay", values: [1, 3, 1, 2, 2, 4, updated ? 22 : 2] }]
    })),
  sample("value", "Big number · goal and change", "Is this week better than last week? Have we reached the goal?",
    updated => ({ component: "BigNumber", prepare: "valueView", input: {
      label: "Orders shipped", value: updated ? 1030 : 870, comparison: { value: 800, label: "Last week" },
      direction: "higher-is-better", target: { value: 1000, label: "Weekly goal" }, meter: true
    } })),
  sample("forecast", "Orders · moving forecast", "Where do estimates begin? Check July, then accept the next report and see whether the boundary moved with it.",
    revised => {
      const end = revised ? 7 : 5
      const frame = solver("AreaChart", "area", "Monthly orders", {
        series: ["Orders"],
        rows: [25, 40, 32, 55, 47, revised ? 41 : 52, revised ? 65 : 58, 68, 56, 79, 82, 76]
          .map((value, i) => ({ id: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][i], x: i + 1, values: [value] }))
      })
      frame.source.styleRules = [
        { when: { axis: "x", eq: end + 1 }, style: { dataState: "pending" } },
        { when: { axis: "x", gt: end + 1 }, style: { dataState: "projected" } }
      ]
      return frame
    }),
  sample("capacity", "Capacity · stacked states", "Compare working, starting and planned machines. Which depot has the most work left to do? What changes when the new machines come online?",
    revised => {
      const frame = solver("StackedBarChart", "stacked-bar", "Machines by depot", {
        series: ["Working", "Starting", "Planned"],
        rows: [["North", 38, 23, 14], ["East", 24, 19, 40], ["South", 42, 12, 22], ["West", 32, 26, 28]]
          .map(([id, a, b, c]) => ({ id, values: revised ? [a + b, c / 2, c / 2] : [a, b, c] }))
      })
      frame.source.theme = {
        version: 1,
        tokens: { ramp: { ink: "#995123" } },
        dataStates: {
          pending: { fill: { fill: "{ramp.ink}", fillOpacity: .15, pattern: {
            type: "grid", cell: { polygon: [[0, 0], [.5, .35], [1, 0], [1, .6], [.5, 1], [0, .6]] },
            pitch: 10, size: 7, shade: { top: .45, bottom: 1 }
          } } },
          projected: { fill: { pattern: { type: "hatch", spacing: 5 }, stroke: "mark", strokeDasharray: "2 3", strokeWidth: 1 } }
        }
      }
      frame.source.styleRules = [
        { when: { field: "category", eq: "Starting" }, style: { dataState: "pending" } },
        { when: { field: "category", eq: "Planned" }, style: { dataState: "projected" } }
      ]
      return frame
    }),
  sample("allocation", "Allocation · fill overrides", "Which share is still pending? Check whether the texture follows the smaller share after an update. Can you tell the states apart without color?",
    revised => {
      const frame = solver("DonutChart", "donut", "Build budget in thousands", {
        rows: [{ id: "Paid", value: revised ? 61 : 38 }, { id: "Invoices", value: revised ? 9 : 32 }, { id: "Estimate", value: 30 }]
      })
      frame.source.styleRules = [
        { when: true, style: { fill: "#176269" } },
        { when: { field: "category", eq: "Invoices" }, style: { dataState: "pending", pattern: { type: "grid", cell: "square", pitch: 7, size: 4 } } },
        { when: { field: "category", eq: "Estimate" }, style: { dataState: "projected", pattern: { type: "hatch", angle: 45, spacing: 5 } } }
      ]
      return frame
    }),
  sample("calendar", "Calendar heatmap", "Which date has no reading? Which date recorded zero? Recheck after the late report.",
    updated => ({ component: "CalendarHeatmapRecipe", prepare: "calendarView", input: {
      date: "day", value: "orders", weekStart: 1, id: "day",
      data: Array.from({ length: 28 }, (_, i) => ({ day: "2026-02-" + String(i + 1).padStart(2, "0"),
        orders: i === 9 && !updated ? null : i === 16 ? 0 : 2 + i * 7 % 13 }))
    } }))
]

// The historical replay corpus is larger than the public gallery.
const examples = {
  gauntlet: "The review gate removes one risk per project. Which project still carries a risk, and how does that affect its score?",
  crucible: "How much bronze remains after mixing the copper and tin? Check the recorded loss.",
  pile: "Each parcel holds four items. Which categories end with a partial parcel?",
  swarm: "Which group has readings at the same value? Follow their horizontal position.",
  galton: "Step through the measured yields. Which bin includes exactly 100?",
  events: "Step through the sensor readings in arrival order. Which readings arrived after their windows closed?"
}
export const stills = Object.entries(examples).map(([id, question]) => {
  const recipe = structuredClone(recipes.find(row => row.id === id).source.recipe)
  if (id === "pile") recipe.spec.data = [
    ["parcel", "Shipping", 37], ["tray", "Assembly", 24], ["case", "Returns", 14], ["sample", "Quality", 28]
  ].map(([id, category, value]) => ({ id, category, value }))
  if (id === "galton") {
    recipe.spec.bins = 5
    recipe.spec.data.push(...[10, 36, 20, 41, 47, 59, 62, 72, 85, 49, 44, 21, 55, 51, 63].map((value, i) =>
      ({ id: "lot-" + String.fromCharCode(100 + i), value })))
  }
  if (id === "events") {
    recipe.spec.data = [
      ["pulse-a", 12, 0], ["pulse-b", 4, 2], ["pulse-c", 16, 5],
      ["pulse-d", 9, 10], ["pulse-e", 21, 14], ["pulse-f", 10, 19], ["pulse-g", 19, 20]
    ].map(([id, time, watermarkAtArrival]) => ({ id, time, watermarkAtArrival }))
  }
  const { kind, request } = settledView(recipe)
  let native
  if (id === "pile") native = { component: recipe.chart, source: { version: 1, chart: "unit-pile", title: "Parcels · four to a unit",
    plot: { width: 520, height: 360 }, data: { unitValue: recipe.spec.unitValue, rows: recipe.spec.data.map(row => ({ id: row.category, value: row.value })) } } }
  if (kind === "swarm") native = { component: "SwarmPlot", source: { version: 1, chart: kind, ...request } }
  if (kind === "sankey") native = { component: "SankeyDiagram", source: { kind, ...request } }
  return { id, label: recipe.chart + (id === "crucible" ? " · phases" : id === "gauntlet" ? " · review gate" : kind === "plot" ? " · arrivals" : " · still"), component: recipe.chart, question,
    prepare: id === "crucible" ? "crucibleView" : "settledView", input: recipe, ...native }
})
stills.push({
  id: "custom", component: "PhysicsCustomChart", label: "Custom drops · library returns",
  prepare: "dropView", question: "One spine is one book. Hover a delivery to read the whole bag. Which slot had no returns? Which delivery carried the most books?",
  input: {
    columns: ["Lobby", "North", "South", "Mobile"], yLabel: "Books returned",
    data: [["Lobby", 2], ["South", 1], ["Mobile", 3], ["Lobby", 1], ["South", 2], ["South", 1], ["Mobile", 1]]
      .map(([column, amount], i) => ({ id: "Bag " + (i + 1), column, amount }))
  }
})

for (const sample of comparisons) for (const frame of [sample, sample.updated]) {
  const { input } = frame
  if (sample.id === "value") frame.source = {
    version: 1, chart: "big-number", title: input.label, plot: { width: 340, height: 190 },
    data: [input, input.comparison, input.target].map(({ label, value }) => ({ id: label, value }))
  }
  if (sample.id === "calendar") frame.source = {
    version: 1, chart: "calendar-heatmap", title: "Orders · February 2026", plot: { width: 250, height: 272 }, data: input.data
  }
  if (sample.id === "survey") frame.source.axes = { x: { ticks: [-.5, -.25, 0, .25, .5, .75] } }
}

export const reviewSamples = [...comparisons, ...stills]
export const reviewCases = reviewSamples.flatMap(sample => [sample, sample.updated].flatMap((item, i) =>
  item?.source ? [{ component: item.component, name: "Review " + sample.id + (i ? " updated" : ""), input: item.source }] : []))
