import React, { useEffect, useRef, useState } from "react"
import { Link } from "./routing.jsx"
import { editionHref } from "./pagesPaths.js"
import { mountScatterplot } from "../../../experiments/semiotic-4/packages/browser/dist/index.js"
import CodeBlock from "../components/CodeBlock"
import "./quickstart.css"

const readings = [
  { id: "08:00", x: 0, y: 11 },
  { id: "08:10", x: 10, y: 9 },
  { id: "08:20", x: 20, y: 15 },
  { id: "08:30", x: 30, y: 21 },
  { id: "08:40", x: 40, y: 18 },
  { id: "08:50", x: 50, y: 23 },
  { id: "09:00", x: 60, y: 17 },
  { id: "09:10", x: 70, y: 19 },
  { id: "09:20", x: 80 },
]
const initialCount = 5
const chartOptions = {
  capacity: 6,
  plot: { width: 540, height: 190 },
  title: "Morning cycle counts",
  axes: { x: { label: "Minutes after 08:00" }, y: { label: "Riders per 10 minutes" } },
  seriesLabel: "Count",
}

const commands = `git clone --branch experiment/semiotic-4-rust-lean https://github.com/nteract/semiotic.git
cd semiotic
npm ci
cd experiments/semiotic-4
npm --prefix packages/browser run build
npx --no-install vite preview --outDir . --host 127.0.0.1 --port 4174 --strictPort`

const html = `<div id="chart"></div>
<button id="push">Add the 08:50 reading</button>

<script type="importmap">
  { "imports": { "@semiotic-experiment/host-core/": "./packages/host-core/dist/" } }
</script>
<script type="module">
  import { mountScatterplot } from "./packages/browser/dist/index.js"

  const chart = await mountScatterplot(document.querySelector("#chart"), {
    capacity: 6,
    plot: { width: 540, height: 190 },
    title: "Morning cycle counts",
    axes: { x: { label: "Minutes after 08:00" }, y: { label: "Riders per 10 minutes" } },
    seriesLabel: "Count",
    data: [
${readings
  .slice(0, initialCount)
  .map(({ id, x, y }) => `      { id: "${id}", x: ${x}, y: ${y} }`)
  .join(",\n")}
    ]
  }, { autoResize: true })

  document.querySelector("#push").onclick = (event) => {
    chart.push({ id: "08:50", x: 50, y: 23 })
    event.currentTarget.disabled = true
  }
</script>`

export default function Quickstart() {
  const mount = useRef(null)
  const chart = useRef(null)
  const [ready, setReady] = useState(false)
  const [count, setCount] = useState(initialCount)
  const [error, setError] = useState("")
  const [observation, setObservation] = useState("")

  useEffect(() => {
    let active = true
    mountScatterplot(mount.current, {
      ...chartOptions,
      data: readings.slice(0, initialCount),
    }, { autoResize: true })
      .then((owner) => {
        if (!active) {
          owner.dispose()
          return
        }
        chart.current = owner
        setReady(true)
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      })
    return () => {
      active = false
      chart.current?.dispose()
      chart.current = null
    }
  }, [])

  function update(reset) {
    const owner = chart.current
    if (!owner || (!reset && count >= readings.length)) return
    const receipt = reset
      ? owner.setData(readings.slice(0, initialCount))
      : owner.push(readings[count])
    if ("error" in receipt || owner.presentationError) {
      setError(String(receipt.error ?? owner.presentationError))
      return
    }
    setCount(reset ? initialCount : count + 1)
    setObservation("")
  }

  function inspect() {
    const { evidence, table } = chart.current.semanticScene()
    const missing = table.rows.filter((row) => row.missing.length).map((row) => row.id)
    setObservation(
      `${evidence.sourceRowCount} retained, ${evidence.drawnRowCount} plotted, ${evidence.omittedRowCount} omitted.` +
        (missing.length ? ` Missing coordinates for ${missing.join(", ")}.` : ""),
    )
  }

  return (
    <article className="v4-quickstart">
      <h1>Build your first chart</h1>
      <p className="v4-quickstart-summary">
        Mount a scatterplot with five readings, then push another reading into the same chart. The
        browser runs the Semiotic 4 Rust engine through WebAssembly.
      </p>

      <section aria-labelledby="try-scatter">
        <h2 id="try-scatter">Try a live update</h2>
        <p>
          Each point records cyclists counted in a ten-minute interval. Push readings to move the
          six-record window. Hover a point, or focus the plot and use the arrow keys to inspect its
          values. Hold Shift with an arrow to move along that plot axis. The final reading at
          09:20 has a missing count. Inspect the retained readings to see how the chart accounts
          for it.
        </p>
        <div className="v4-quickstart-example">
          <div className="v4-quickstart-controls">
            <button
              type="button"
              disabled={!ready || count === readings.length}
              onClick={() => update(false)}
            >
              Push next reading
            </button>
            <button
              type="button"
              disabled={!ready || count === initialCount}
              onClick={() => update(true)}
            >
              Reset readings
            </button>
            <button type="button" disabled={!ready} onClick={inspect}>Inspect retained readings</button>
            <span role="status">
              {ready
                ? `${Math.min(count, chartOptions.capacity)} readings in view`
                : error
                  ? ""
                  : "Loading chart…"}
            </span>
          </div>
          {error && <p role="alert">The chart could not complete the request. {error}</p>}
          <output className="v4-quickstart-observation" aria-label="Render evidence">{observation}</output>
          <div className="v4-quickstart-plot" ref={mount} />
        </div>
      </section>

      <section aria-labelledby="read-chart">
        <h2 id="read-chart">Read the same evidence in code</h2>
        <p>
          On a scatter, line or bar chart, the handle returns the retained rows, each plotted
          mark’s shape and the rows reachable by keyboard. A missing coordinate keeps its row in
          the table. This call reads up to 100 rows from the current revision.
        </p>
        <CodeBlock language="javascript" code={`const { evidence, table } = await chart.semanticScene(0, 100)
console.log(evidence.drawnRowCount, evidence.omittedRowCount)
console.table(table.rows.map(({ id, cells, missing }) => ({ id, cells, missing })))`} codeAreaLabel="Read chart evidence from the mounted handle" />
        <p><Link to="/v4/reference/chart-communication">Ask a question, draw the answer and follow its citations</Link>.</p>
        <p><Link to="/v4/reference/semantic-scene">Read about keyboard navigation, page statistics and observation streams</Link>.</p>
      </section>

      <section aria-labelledby="build-host">
        <h2 id="build-host">Build the browser host</h2>
        <p>
          For a read-only embed, native command or notebook wheel, start with the{" "}
          <Link to="/v4/reference/native-delivery">preview downloads</Link>. To build the live
          scatter host used above, start with Git, Node.js 22.23.2 and Rustup. The checkout pins Rust
          1.89.0. From a terminal, run these commands to compile the host and serve the example
          files.
        </p>
        <CodeBlock
          language="bash"
          code={commands}
          codeAreaLabel="Build and serve the browser host"
        />
        <p>
          Open <code>http://127.0.0.1:4174/examples/browser-scatter.html</code> to try the supplied
          browser example.
        </p>
      </section>

      <section aria-labelledby="mount-chart">
        <h2 id="mount-chart">Mount your own chart</h2>
        <p>
          Save this as <code>first-chart.html</code> inside <code>experiments/semiotic-4</code> and
          open <code>http://127.0.0.1:4174/first-chart.html</code>. A stable <code>id</code> identifies each
          reading. When the window reaches its capacity, the next push evicts the oldest row.
        </p>
        <CodeBlock language="html" code={html} codeAreaLabel="Standalone scatterplot HTML" />
        <p>
          Call <code>chart.setData(rows)</code> to replace the window and{" "}
          <code>chart.dispose()</code> when the chart leaves the page. Each chart owns its own data
          and selection.
        </p>
      </section>

      <section aria-labelledby="chart-hosts">
        <h2 id="chart-hosts">Choose a host for another chart</h2>
        <p>
          Install the <Link to="/v4/reference/v3-react-profile">dashboard preview tarballs</Link>{" "}
          for the <code>@semiotic</code> imports. The generated framework examples still use
          the original <code>@semiotic-experiment</code> packages.
        </p>
        <ul>
          <li>
            <Link to="/charts/line-chart">Line</Link> uses <code>mountLine</code> from{" "}
            <code>@semiotic/static-host</code>. Pass x/y or time/value observations.
            For late arrivals or aggregate values, see the{" "}
            <Link to="/v4/reference/line-ingestion">event-time and window guide</Link>. The same
            package provides <code>mountChart</code> for a{" "}
            <Link to="/charts/bar-chart">bar chart</Link>.
          </li>
          <li>
            <Link to="/charts/histogram">Histograms</Link>,{" "}
            <Link to="/charts/heatmap">heatmaps</Link> and{" "}
            <Link to="/charts/waterfall-chart">waterfalls</Link> use <code>mountHistogram</code>,{" "}
            <code>mountHeatmap</code> and <code>mountWaterfall</code> from{" "}
            <code>@semiotic-experiment/chart-feeds</code>. Pass initial records in <code>data</code>,
            then call <code>push</code> on the same chart to add more.{" "}
            <a href={editionHref("/v4-examples/chart-updates/index.html")}>Try the five mounted charts</a>.
          </li>
          <li>
            The chart-feeds package also exports <code>mountGroupedBar</code>, <code>mountPie</code>{" "}
            and <code>mountSankey</code>. On a grouped bar chart, pass <code>{"axes: { y: { ticks: 5 } }"}</code> in the
            request to ask for about five value labels. Its category axis keeps the group names.
            See the <Link to="/v4/reference/chart-furniture#ticks-a-request-asks-for">numeric tick example</Link>{" "}
            for explicit values and custom units. Try the{" "}
            <Link to="/v4/reference/chart-furniture">clinic comparison</Link> to follow a shift
            between grouped bars and shares using the legend and the data table.
          </li>
          <li>
            <Link to="/frames/network-frame">Network</Link> and{" "}
            <Link to="/frames/physics-frame">physics</Link> use <code>createNetworkChart</code> and{" "}
            <code>createPhysicsChart</code>. These headless owners return layout data for your
            application to draw. For nine of the physics recipes, <code>settledView</code> returns a{" "}
            <Link to="/v4/reference/physics-frame#a-reading-without-motion">chart you can mount without motion</Link>.
          </li>
        </ul>
        <p>
          To animate the scatterplot above, add <code>{"animation: { transition: true }"}</code> to
          the request. After a push, <code>await chart.animation.finished()</code> tells you when
          the marks settle or the transition is interrupted. The{" "}
          <Link to="/v4/reference/animation#transition-timing">transition timing guide</Link>{" "}
          shows how to time individual marks and let old marks exit before new ones arrive.
        </p>
        <p>
          The React, Vue and Angular adapters each export <code>Line</code> from{" "}
          <code>/line</code>, <code>Scatterplot</code> from <code>/scatterplot</code>, and{" "}
          <code>Histogram</code>, <code>Heatmap</code>, <code>Waterfall</code> and a component for
          each of the other chart-feeds mounts from <code>/charts</code>. For example, import <code>Line</code> from{" "}
          <code>@semiotic-experiment/scatter-react/line</code>. Substitute{" "}
          <code>scatter-vue</code> or <code>scatter-angular</code> for the other frameworks.
          Pass initial records in <code>data</code> and chart options in <code>request</code>.
          React’s <code>onChartChange</code> and the Vue and Angular <code>chartChange</code>{" "}
          events supply the mounted handle for later pushes. <code>onChartState</code> in React,{" "}
          <code>chart-state</code> in Vue and <code>chartState</code> in Angular report the marks a
          reader hovers, focuses and selects.
        </p>
      </section>
    </article>
  )
}
