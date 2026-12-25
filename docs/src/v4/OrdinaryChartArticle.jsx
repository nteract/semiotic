import React, { lazy, Suspense } from "react"
import { Link, useLocation } from "./routing.jsx"
import { editionHref } from "./pagesPaths.js"
import CodeBlock from "../components/CodeBlock"
import { FrameLinks } from "./FrameExplorer.jsx"
import "./quickstart.css"

const LineCurveDemo = lazy(() => import("./LineCurveDemo.jsx"))
const ConnectedScatterDemo = lazy(() => import("./ConnectedScatterDemo.jsx"))
const TransactionScatterDemo = lazy(() => import("./TransactionScatterDemo.jsx"))
const stock = {
  capacity: 3,
  legend: false,
  orderField: "day",
  direction: true,
  animation: false,
  annotations: [{ type: "label", pointId: "Tuesday", label: "Low stock" }],
  title: "Shop inventory",
  axes: { x: { label: "Stock on hand", extent: [15, 45] }, y: { label: "Orders filled", extent: [20, 36] } },
  data: [
    { id: "Wednesday", day: 3, x: 30, y: 26 },
    { id: "Monday", day: 1, x: 42, y: 32 },
    { id: "Tuesday", day: 2, x: 18, y: 30 },
  ],
}
const thursday = { id: "Thursday", day: 4, x: 23, y: 21 }
const stockPointCode = ({ id, day, x, y }) => `{ id: "${id}", day: ${day}, x: ${x}, y: ${y} }`
const examples = {
  "/charts/connected-scatterplot": {
    title: "Connected scatterplot",
    summary: "Follow one shop through time as both stock and orders change. Orders fall for two days. Stock falls too, then recovers. That turn to the right on Wednesday is the part a stock total would miss.",
    demo: <ConnectedScatterDemo request={stock} next={thursday} />,
    code: `import { mountConnectedScatterplot } from "@semiotic/static-host"

const chart = mountConnectedScatterplot(document.querySelector("#chart"), {
  capacity: ${stock.capacity},
  legend: false,
  orderField: "day",
  direction: true,
  animation: false,
  annotations: [{ type: "label", pointId: "Tuesday", label: "Low stock" }],
  title: "${stock.title}",
  axes: {
    x: { label: "${stock.axes.x.label}", extent: [${stock.axes.x.extent.join(", ")}] },
    y: { label: "${stock.axes.y.label}", extent: [${stock.axes.y.extent.join(", ")}] }
  },
  data: [
${stock.data.map(day => "    " + stockPointCode(day)).join(",\n")}
  ]
})
await chart.ready
await chart.push(${stockPointCode(thursday)})`,
    reading: <>The rows arrive out of order. <code>orderField</code> sorts each batch by a unique number or date. A push must follow the previous batch. Use <code>setData</code> for late corrections. Omit the field for arrival order. Each point needs a unique string <code>id</code> and finite <code>x</code> and <code>y</code>. Build the static host from the v4 checkout to use this entry point. The downloadable preview at <code>8cb6f1b</code> predates it.</>,
  },
  "/charts/histogram": {
    title: "Histogram",
    summary: "See how often observations fall within each interval. Each bar here counts requests in a five-millisecond latency bin.",
    code: `import { mountHistogram } from "@semiotic-experiment/chart-feeds"

const chart = await mountHistogram(document.querySelector("#chart"), {
  title: "Request latency (ms)",
  xField: "latency",
  x: { start: 0, step: 5, bins: 12 },
  capacity: 60,
  data: [{ latency: 12 }, { latency: 17 }, { latency: 13 }]
})

chart.push({ latency: 14 })`,
    reading: <>The last request raises the count in the 10–15 ms bin to three. Omit <code>x</code> to derive the range from the retained data. Use <code>{'x: { step: 60000, bins: 5 }'}</code> with millisecond timestamps to keep five one-minute buckets visible as new events arrive. To total a measure within time bins, select its <code>valueField</code>, set <code>aggregation: "sum"</code>, and use a numeric timestamp as <code>xField</code>.</>,
  },
  "/charts/heatmap": {
    title: "Heatmap",
    summary: "Compare measurements at the intersections of two axes. Here each cell totals the number of visits to a clinic during one shift.",
    code: `import { mountHeatmap } from "@semiotic-experiment/chart-feeds"

const chart = await mountHeatmap(document.querySelector("#chart"), {
  title: "Clinic visits by shift",
  xField: "shift", x: { categories: ["Morning", "Evening"] },
  yField: "clinic", y: { categories: ["North", "South"] },
  valueField: "visits", aggregation: "sum", showValues: true,
  data: [
    { shift: "Morning", clinic: "North", visits: 5 },
    { shift: "Evening", clinic: "South", visits: 8 }
  ]
})

chart.push({ shift: "Morning", clinic: "North", visits: 3 })`,
    reading: <>The North morning cell now represents eight visits. <code>showValues</code> prints that committed total when the cell has room for it. For individual observations on numeric axes, use <code>aggregation: "count"</code> and set the bin counts on <code>x</code> and <code>y</code>. Inspect a cell to read its exact value. To see which orders share a cell, try the <Link to="/charts/scatterplot">transaction example</Link>.</>,
  },
  "/charts/line-chart": {
    title: "Line chart",
    summary: "A bike station opens with 12 bikes. A truck delivers six more at minute 10. Each reading records the inventory just after a change.",
    demo: <LineCurveDemo />,
    code: `import { mountLine } from "@semiotic/static-host"

const chart = mountLine(document.querySelector("#chart"), {
  curve: "stepAfter", fitWidth: true, title: "Station inventory",
  axes: { x: { label: "Minute" }, y: { label: "Bikes", extent: [10, 20] } },
  data: [
    { id: "Opening", time: 0, value: 12 },
    { id: "Delivery", time: 10, value: 18 }
  ]
})
await chart.ready

await chart.push([
  { id: "Rentals", time: 20, value: 15 },
  { id: "Returns", time: 30, value: 19 }
])`,
    reading: <>The default curve is <code>linear</code>. Use <code>stepAfter</code> for a count that holds until the next change, <code>stepBefore</code> for a count that applies to the preceding interval, or <code>step</code> to change halfway between readings. Rows can also use <code>x</code> and <code>y</code>. A missing coordinate creates a break in the path. For out-of-order arrivals, <code>eventTime.lateness</code> lets the line hold observations until their order is known. The <Link to="/v4/reference/line-ingestion">line ingestion guide</Link> covers late arrivals, flushing, and time-window statistics.</>,
  },
  "/charts/box-plot": {
    title: "Box plot",
    summary: "Which region has the higher median order? Compare signed amounts on one scale. The box spans the middle half of orders. The line marks the median and the dots flag outliers.",
    demo: <TransactionScatterDemo distributions />,
    code: `import { mountBox, prepareBoxPlot } from "@semiotic-experiment/chart-feeds"

const orders = [
  { id: "Gift", region: "North", amount: 0 },
  { id: "Sale", region: "North", amount: 25 },
  { id: "Refund", region: "North", amount: -5 },
  { id: "Pending", region: "North", amount: null },
  { id: "Web", region: "South", amount: 26 },
  { id: "Store", region: "South", amount: 28 }
]
const prepare = (data, revision) => prepareBoxPlot({
  data, categoryField: "region", valueField: "amount", unit: "USD", revision, inset: 8
})
const first = prepare(orders, 1)
const chart = await mountBox(document.querySelector("#chart"), {
  data: first.data, axes: { y: { label: "Amount (USD)" } }
})

const corrected = prepare(orders.map(order => order.id === "Refund"
  ? { ...order, region: "South", amount: -7 } : order), 2)
chart.push(corrected.data)
const north = corrected.trace.groups.find(group => group.category === "North")
chart.select(north.median.markId) // $12.50 from Gift and Sale`,
    reading: <>The smaller example above replaces the full set of samples on each push. Use <code>median.sourceIds</code> to find the middle observations, including ties. Each outlier has its own order ID. Pass <code>includeIds</code> to filter by ID and inspect <code>trace.inputs</code> for missing and filtered rows. The <Link to="/charts/scatterplot">scatterplot example</Link> follows individual orders into cells. <Link to="/features/linked-charts">Pin a region and compare daily totals</Link> on the same ledger.</>,
  },
  "/charts/scatterplot": {
    title: "Scatterplot",
    summary: "Compare orders by day and item count. Color identifies the region and circle area shows how much money changed hands.",
    demo: <TransactionScatterDemo />,
    code: `import { mountScatterplot } from "@semiotic/scatter-host"

const chart = await mountScatterplot(document.querySelector("#chart"), {
  title: "Orders by day", axes: { x: { label: "Day" }, y: { label: "Items" } },
  xField: "day", yField: "items", categoryField: "region", sizeField: "magnitude",
  points: {
    colors: { North: "#196783", South: "#b84919" }, fill: "#475561",
    size: { label: "Absolute amount (USD)", domain: [0, 80], range: [3, 16] }
  },
  data: [
    { id: "Sale", day: 1, items: 3, region: "North", magnitude: 25 },
    { id: "Gift", day: 1, items: 3, region: "North", magnitude: 0 }
  ]
})

chart.push({ id: "Retail", day: 3, items: 2, region: "South", magnitude: 20 })`,
    reading: <>The range gives the smallest and largest radii in pixels. The domain stays fixed through pushes and corrections. Missing sizes stay in the table. Each drawn row reports how many other points share its coordinates. The second view counts those same rows by day and item range. Use <Link to="/v4/reference/chart-updates#tracing-a-bin"><code>binTrace</code> on the heatmap</Link> to recover the order IDs before and after a correction. Compare <Link to="/charts/box-plot">regional medians in a longer ledger</Link>. Build the scatter host from the v4 checkout to use <code>points.size</code>.</>,
  },
  "/charts/waterfall-chart": {
    title: "Waterfall chart",
    summary: "Follow a running balance through signed changes. Each bar begins where the previous balance ended.",
    code: `import { mountWaterfall } from "@semiotic-experiment/chart-feeds"

const chart = await mountWaterfall(document.querySelector("#chart"), {
  title: "Cash balance", initialValue: 100, connectors: true,
  xField: "step", valueField: "amount", capacity: 3,
  data: [
    { step: "Sales", amount: 45 },
    { step: "Returns", amount: -18 }
  ]
})

chart.push({ step: "Fees", amount: -7 })`,
    reading: <>Fees reduce the balance from 127 to 120. Each connector crosses the gap at the balance where the previous bar ended. A bounded window carries evicted changes into the starting balance. Set <code>x: "time"</code> to place each bar at its observation time. You can select positive and negative bar colors and adjust the gap between bars. Custom connector color and width still use v3.</>,
  },
}

export default function OrdinaryChartArticle({ page, notice }) {
  const { title, summary, code, reading, demo } = examples[page.path]
  // Keep a bookmarked configuration above any demo that grows when WASM loads.
  const { hash } = useLocation()
  const leadWithFrames = demo && hash
  const frames = <FrameLinks path={page.path} preserveArchivedBookmarks />
  return (
    <article className="v4-quickstart" aria-labelledby="ordinary-chart-title">
      <h1 id="ordinary-chart-title">{title}</h1>
      <p className="v4-quickstart-summary">{summary}</p>
      {leadWithFrames && frames}
      {demo && <Suspense key={page.path} fallback={<p role="status">Loading chart…</p>}>{demo}</Suspense>}
      <h2>Initial data and pushes</h2>
      <CodeBlock language="javascript" code={code} codeAreaLabel={title + " with an initial batch and a push"} />
      <p>{reading}</p>
      <p>
        Call <code>chart.dispose()</code> when removing the chart. See the{" "}
        <Link to="/v4/reference/chart-updates">data and push updates guide</Link> for installation and updates.
      </p>
      {!leadWithFrames && frames}
      {notice}
      <p><a href={editionHref("/v3" + page.path)}>Read the Semiotic 3 {title.toLowerCase()} reference</a></p>
    </article>
  )
}
