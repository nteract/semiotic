import React, { lazy, Suspense } from "react"
import { Link } from "./routing.jsx"
import { editionHref } from "./pagesPaths.js"
import CodeBlock from "../components/CodeBlock"
import { FrameLinks } from "./FrameExplorer.jsx"
import "./quickstart.css"

const ConnectedScatterDemo = lazy(() => import("./ConnectedScatterDemo.jsx"))
const stock = {
  capacity: 3,
  legend: false,
  orderField: "day",
  direction: true,
  animation: false,
  xExtent: [15, 45],
  yExtent: [20, 36],
  annotations: [{ type: "label", pointId: "Tuesday", label: "Low stock" }],
  labels: { title: "Shop inventory", xLabel: "Stock on hand", yLabel: "Orders filled" },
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
    code: `import { mountConnectedScatterplot } from "@semiotic-experiment/static-host"

const chart = mountConnectedScatterplot(document.querySelector("#chart"), {
  capacity: ${stock.capacity},
  legend: false,
  orderField: "day",
  direction: true,
  animation: false,
  xExtent: [${stock.xExtent.join(", ")}],
  yExtent: [${stock.yExtent.join(", ")}],
  annotations: [{ type: "label", pointId: "Tuesday", label: "Low stock" }],
  labels: { title: "Shop inventory", xLabel: "Stock on hand", yLabel: "Orders filled" },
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
    reading: <>The North morning cell now represents eight visits. <code>showValues</code> prints that committed total when the cell has room for it. For individual observations on numeric axes, use <code>aggregation: "count"</code> and set the bin counts on <code>x</code> and <code>y</code>. Inspect a cell to read its exact value.</>,
  },
  "/charts/line-chart": {
    title: "Line chart",
    summary: "Trace a single measurement through an ordered series. These readings track the number of riders crossing a bridge in successive ten-minute intervals.",
    code: `import { mountLine } from "@semiotic-experiment/static-host"

const chart = mountLine(document.querySelector("#chart"), {
  labels: { title: "Bridge traffic", xLabel: "Minute", yLabel: "Riders" },
  data: [{ time: 0, value: 12 }, { time: 10, value: 18 }]
})
await chart.ready

await chart.push({ time: 20, value: 15 })`,
    reading: <>Rows can also use <code>x</code> and <code>y</code>. A missing coordinate creates a break in the path. For out-of-order arrivals, <code>eventTime.lateness</code> lets the line hold observations until their order is known. The <Link to="/v4/reference/line-ingestion">line ingestion guide</Link> covers late arrivals, flushing, and time-window statistics.</>,
  },
  "/charts/scatterplot": {
    title: "Scatterplot",
    summary: "Compare two measurements on each observation. Position gives the elapsed time and temperature of a reading, while color distinguishes stations.",
    code: `import { mountScatterplot } from "@semiotic-experiment/scatter-host"

const chart = await mountScatterplot(document.querySelector("#chart"), {
  labels: { title: "Station readings", xLabel: "Minute", yLabel: "Temperature (°C)" },
  categoryField: "station",
  points: { colors: { North: "#236999", South: "#aa5421" } },
  data: [
    { time: 0, value: 21, station: "North" },
    { time: 3, value: 19, station: "South" }
  ]
})

chart.push({ time: 6, value: 22, station: "North" })`,
    reading: <>The third point takes the North station color. Use <code>xField</code> and <code>yField</code> for other numeric columns. Points at the same coordinates may overlap. The accessible data table retains both observations.</>,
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
  return (
    <article className="v4-quickstart" aria-labelledby="ordinary-chart-title">
      <h1 id="ordinary-chart-title">{title}</h1>
      <p className="v4-quickstart-summary">{summary}</p>
      {demo && <Suspense fallback={<p role="status">Loading chart…</p>}>{demo}</Suspense>}
      <h2>Initial data and pushes</h2>
      <CodeBlock language="javascript" code={code} codeAreaLabel={title + " with an initial batch and a push"} />
      <p>{reading}</p>
      <p>
        Call <code>chart.dispose()</code> when removing the chart. See the{" "}
        <Link to="/v4/reference/chart-updates">data and push updates guide</Link> for installation and updates.
      </p>
      <FrameLinks path={page.path} preserveArchivedBookmarks />
      {notice}
      <p><a href={editionHref("/v3" + page.path)}>Read the Semiotic 3 {title.toLowerCase()} reference</a></p>
    </article>
  )
}
