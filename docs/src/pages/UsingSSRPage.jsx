import React from "react"
import PageLayout from "../components/PageLayout"
import CodeBlock from "../components/CodeBlock"
import { Link } from "react-router-dom"

export default function UsingSSRPage() {
  return (
    <PageLayout
      title="Server-Side Rendering"
      breadcrumbs={[
        { label: "Server-Side Rendering", path: "/using-ssr" }
      ]}
      prevPage={{ title: "Isotype Chart", path: "/cookbook/isotype-chart" }}
      nextPage={{ title: "SSR Gallery", path: "/ssr-gallery" }}
    >
      <p>
        Semiotic works in server-side rendering environments like Next.js App
        Router, Remix, Astro, and any framework that uses React Server
        Components. Chart HOCs with supplied data can be imported and rendered
        directly from a Server Component. Their package modules include{" "}
        <code>"use client"</code>, so Next.js recognizes the boundary without
        requiring a wrapper or turning the importing page into a Client
        Component. For output without a browser at all — static site generation,
        email rendering, OG image previews — Semiotic also provides a dedicated
        server rendering API.
      </p>

      <h2 id="runtime-output">Choose a runtime and output</h2>
      <p>
        Start with <code>renderChart(component, props, options)</code> for the same
        high-level props used by React charts. Static rendering requires real data
        (or nodes/edges/areas for the relevant family); it cannot consume a push ref.
        Set numeric dimensions for predictable exports.
      </p>
      <table className="recipe-customization-table">
        <thead><tr><th>Runtime / output</th><th>Public entry and API</th><th>Requirements</th></tr></thead>
        <tbody>
          <tr>
            <td>Browser, iframe, or edge runtime → SVG</td>
            <td><code>semiotic/server/edge</code>: <code>renderChart</code>, <code>renderChartWithEvidence</code></td>
            <td>Synchronous, browser-compatible static markup. No React server shim or Node image codecs.</td>
          </tr>
          <tr>
            <td>Node → SVG</td>
            <td><code>semiotic/server/edge</code>, <code>semiotic/server/node</code>, or <code>semiotic/server</code></td>
            <td>The same SVG API; <code>options.precision</code> rounds geometry while preserving text and identifiers.</td>
          </tr>
          <tr>
            <td>Node → PNG / JPEG</td>
            <td><code>semiotic/server/node</code>: <code>await renderToImage(component, props, options)</code></td>
            <td>Install the optional <code>sharp</code> dependency. It loads when raster export is called.</td>
          </tr>
          <tr>
            <td>Node → GIF</td>
            <td><code>semiotic/server/node</code>: <code>renderToAnimatedGif</code> / <code>renderPhysicsToAnimatedGif</code></td>
            <td>Asynchronous encoding loads optional <code>sharp</code> and <code>gifenc</code>. The edge entry can generate SVG frame sequences.</td>
          </tr>
        </tbody>
      </table>
      <CodeBlock language="js" code={`import { renderChartWithEvidence } from "semiotic/server/edge"

const props = {
  data: [{ month: 1, orders: 18 }, { month: 2, orders: 26 }],
  xAccessor: "month", yAccessor: "orders",
  width: 640, height: 300,
  title: "Monthly orders",
  description: "Orders increased from 18 to 26.",
  summary: "The second month has eight more orders.",
  accessibleTable: true,
  theme: "light"
}
const { svg, evidence } = renderChartWithEvidence("LineChart", props, { precision: 3 })
if (evidence.empty || evidence.markCount === 0) throw new Error("No data marks rendered")
// Also check the expected domains, annotation counts, accessible name, and warnings.`} />
      <p>
        Theme belongs in <code>props.theme</code>; the third argument contains
        render options such as precision. Evidence reports what was drawn; inspect
        its expected marks and domains, plus diagnostics and accessibility, before
        treating an export as correct. See <a href="#render-evidence">render evidence</a>.
      </p>
      <p>
        Area maps need materialized GeoJSON features in <code>areas</code>;
        supply explicit points/lines for those layers. A synchronous renderer does
        not fetch a reference name such as <code>"world"</code>. Load your local
        geography first, or await <code>resolveReferenceGeography</code> from
        <code> semiotic/geo</code> with its required optional geography package,
        then pass the resulting features. This applies to both browser and Node exports.
      </p>

      <p>
        For vector editors and PDF converters, pass <code>{'{ seriesParts: "paths" }'}</code> as
        the third argument to export each x-split line or area interval as its own path. Curves
        continue through the cuts, and dashed strokes keep their phase. At a step transition, a
        plot-bounded SVG viewport keeps each side of the stroke and its corners in its interval.
        The default
        <code> "use"</code> stores each series once and clips references to its intervals.
      </p>

      <h3 id="export-themes">Concrete and adaptive SVG themes</h3>
      <p>
        For a fixed report or raster image, supply a concrete theme such as
        <code> theme: "light"</code>, <code>theme: "dark"</code>, or an explicit
        theme object with concrete colors. An adaptive
        <code>{' theme: { mode: "auto" }'}</code> intentionally retains scoped CSS
        variables and light/dark media rules in the SVG. Its appearance can change
        in the viewing environment. Do not remove those variables as an export cleanup step.
        Custom graphics containing application CSS variables still need their own
        definitions or concrete fallbacks; the server cannot read the page's computed CSS.
      </p>
      <h3 id="export-text">Text layout across runtimes</h3>
      <p>
        <Link to="/annotations/text-layout"><code>usePretextAnnotations</code></Link>
        {" "}from <code>semiotic/text</code> is an opt-in browser hook for supported
        annotation notes. Measurement begins after mount and font loading. SSR,
        hydration, disabled measurement, missing <code>Intl.Segmenter</code>, and
        unavailable font/canvas capabilities retain the normal renderer. It is not
        a synchronous server font-metrics API or a serialized formatter option.
        For predictable exports, choose available fonts and reserve explicit margins.
      </p>
      <p>
        The <Link to="/custom-charts/overview">composition guide</Link> connects
        size/tick helpers, annotations, graphics, custom layouts, and the differences
        between portable configs and React callbacks.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="bounded-rendering">Bounded rendering in a Node request handler</h2>
      <p>
        Create one renderer per application and pass it a JSON request containing{" "}
        <code>component</code>, <code>props</code>, and optional <code>options</code>{" "}
        such as precision. Cap the incoming body while reading it.
        Each accepted request runs in a disposable worker. Its deadline includes
        startup and layout, and its concurrency slot is released after the worker exits.
      </p>
      <CodeBlock language="js" code={`import { createBoundedRenderer } from "semiotic/server/node"

const render = createBoundedRenderer({ maxConcurrent: 2, timeoutMs: 5000 })

// body is the size-limited JSON request text, signal comes from the request.
export async function renderResponse(body, signal) {
  const { svg, evidence } = await render(body, signal)
  return Response.json({ svg, evidence })
}`} />
      <p>
        Defaults allow 1 MiB of UTF-8 input, two concurrent workers, five seconds per
        request, and 128 MiB of V8 old-generation heap per worker. Configure these with{" "}
        <code>maxInputBytes</code>, <code>maxConcurrent</code>, <code>timeoutMs</code>,
        and <code>maxHeapMb</code>. Use host memory quotas for total process memory.
        For scatterplot matrices, <code>maxMatrixWork</code> defaults to 100,000.
        It counts the square of the field count times the row count (at least one),
        plus the number of diagonal histogram buckets, before allocating the grid.
      </p>
      <p>
        <code>maxLayoutWork</code> defaults to 1,000,000. The worker estimates force
        work as (nodes + edges) × iterations, chord matrix size as nodes squared,
        and histogram, violin and ridgeline work as rows × bins. The estimate includes
        nodes inferred from edge endpoints even with a partial node list. It uses at least
        one iteration, row or bin. These checks run before layout. Keep the deadline
        and heap limit in place for other costs.
      </p>
      <p>
        The worker renders the full scene once. It checks <code>maxMarks</code>
        (default 20,000 data marks) and <code>maxOutputBytes</code> (default 2 MiB of
        UTF-8 JSON for SVG and evidence together) before returning the pair. On
        rejection the promise throws a <code>BoundedRenderError</code> with a{" "}
        <code>code</code> such as <code>BUSY</code>, <code>DEADLINE</code>,{" "}
        <code>CANCELLED</code>, <code>WORK_LIMIT</code>, or <code>OUTPUT_LIMIT</code>.
        Rejections return only the code and message. JSON requests use field-name accessors.
        For trusted props with callbacks, use the synchronous API directly.
      </p>
      <p>
        The browser and edge entries provide synchronous rendering. Hosts that need
        to interrupt those calls must use a terminable worker or a separate service.
      </p>

      <h2 id="client-components">Using Semiotic in Next.js App Router</h2>

      <p>
        Every Semiotic component that touches the browser (Frames, Charts,
        ResponsiveFrames, SparkFrames, tooltips, interaction layers) ships with
        a <code>"use client"</code> directive at the top of its module. This
        directive defines the package boundary. Your Server Component may import
        and render a chart directly as long as the props crossing
        that boundary are serializable:
      </p>

      <CodeBlock
        code={`// app/dashboard/page.tsx — Server Component
import { LineChart } from "semiotic/xy"

export default async function Dashboard() {
  const revenueData = await fetchRevenue()
  return (
    <LineChart
      width={800}
      height={400}
      data={revenueData}
      xAccessor="month"
      yAccessor="revenue"
    />
  )
}`}
        language="jsx"
      />

      <p>
        Add <code>"use client"</code> to an app-owned wrapper only when your own
        code uses hooks, browser APIs, push refs, or non-serializable callback
        props. Merely rendering a Semiotic HOC does not require that ceremony.
      </p>

      <h3 id="turbopack-workaround">Bundler note: Turbopack subpath resolution</h3>

      <p>
        At time of writing, Turbopack (Next.js's default dev bundler in
        recent versions) intermittently fails to resolve Semiotic's
        sub-path exports — <code>{`Module not found: Can't resolve 'semiotic/xy'`}</code>{" "}
        from a Server Component, even though Node, webpack, esbuild, and
        Vite all resolve them correctly. The package's <code>exports</code>{" "}
        map is well-formed; the issue is in Turbopack's exports
        resolution path.
      </p>

      <p>
        Until that's resolved upstream, opt out of Turbopack with the{" "}
        <code>--webpack</code> flag on both <code>dev</code> and{" "}
        <code>build</code>:
      </p>

      <CodeBlock
        code={`{
  "scripts": {
    "dev": "next dev --webpack",
    "build": "next build --webpack",
    "start": "next start"
  }
}`}
        language="json"
      />

      <p>
        Webpack handles Semiotic's exports map with no special config.
        If you're testing against a local copy of Semiotic via{" "}
        <code>file:</code> in <code>package.json</code>, also pass{" "}
        <code>--install-links</code> to <code>npm install</code> so the
        package is copied rather than symlinked — npm's default symlink
        behavior breaks resolution under both bundlers.
      </p>

      <h3 id="importing-from-server-components">When to add a client wrapper</h3>

      <p>
        A thin client wrapper is useful when chart behavior belongs to the
        application: local state, event handlers, function accessors, browser
        APIs, or a push-driven stream. Keep the Server Component responsible for
        data fetching and pass serializable data into that wrapper:
      </p>

      <CodeBlock
        code={`// app/dashboard/Chart.tsx — client component
"use client"

import { BarChart } from "semiotic/ordinal"

export default function Chart({ data }) {
  return (
    <BarChart
      width={600}
      height={400}
      data={data}
      categoryAccessor="category"
      valueAccessor="value"
      onClick={(datum) => console.log(datum)}
    />
  )
}`}
        language="jsx"
      />

      <CodeBlock
        code={`// app/dashboard/page.tsx — server component
import Chart from "./Chart"

export default async function DashboardPage() {
  const data = await fetchMetrics()
  return (
    <main>
      <h1>Dashboard</h1>
      <Chart data={data} />
    </main>
  )
}`}
        language="jsx"
      />

      <p>
        Here the wrapper is required by the app-owned <code>onClick</code>
        callback, not by the chart import itself.
      </p>

      <h3 id="sub-path-imports">Tree-Shakeable Sub-Path Imports</h3>

      <p>
        When bundle size matters, import from Semiotic's sub-path exports to
        avoid pulling in frame types you don't use:
      </p>

      <CodeBlock
        code={`// Only includes StreamXYFrame and its dependencies
import { StreamXYFrame } from "semiotic/xy"

// Only includes StreamOrdinalFrame
import { StreamOrdinalFrame } from "semiotic/ordinal"

// Only includes StreamNetworkFrame
import { StreamNetworkFrame } from "semiotic/network"`}
        language="jsx"
      />

      <p>
        Each sub-path bundle includes the <code>"use client"</code> directive,
        so Next.js recognizes the client boundary whether a sub-path is imported
        by a Server Component or another Client Component.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="auto-hydration">Isomorphic Auto-Hydration</h2>

      <p>
        Charts backed by Semiotic's five Stream Frames participate in React's
        hydration boundary directly. The same chart component that
        renders interactively on the client also renders server-side as
        inline SVG when called from a React Server Component — no
        separate placeholder, no <code>next/dynamic</code> scaffolding,
        no <code>"use client"</code> ceremony for the chart itself.
      </p>

      <p>
        Covered HOCs:
      </p>

      <ul>
        <li>
          <strong>XY:</strong> <code>LineChart</code>, <code>AreaChart</code>,{" "}
          <code>StackedAreaChart</code>, <code>Scatterplot</code>,{" "}
          <code>ConnectedScatterplot</code>, <code>BubbleChart</code>,{" "}
          <code>Heatmap</code>, <code>ScatterplotMatrix</code>,{" "}
          <code>QuadrantChart</code>, <code>MultiAxisLineChart</code>,{" "}
          <code>CandlestickChart</code>, <code>MinimapChart</code>,{" "}
          <code>XYCustomChart</code>.
        </li>
        <li>
          <strong>Ordinal:</strong> <code>BarChart</code>,{" "}
          <code>StackedBarChart</code>, <code>GroupedBarChart</code>,{" "}
          <code>SwarmPlot</code>, <code>BoxPlot</code>,{" "}
          <code>Histogram</code>, <code>ViolinPlot</code>,{" "}
          <code>RidgelinePlot</code>, <code>DotPlot</code>,{" "}
          <code>PieChart</code>, <code>DonutChart</code>,{" "}
          <code>GaugeChart</code>, <code>FunnelChart</code>,{" "}
          <code>SwimlaneChart</code>, <code>LikertChart</code>,{" "}
          <code>OrdinalCustomChart</code>.
        </li>
        <li>
          <strong>Network:</strong> <code>ForceDirectedGraph</code>,{" "}
          <code>ChordDiagram</code>, <code>SankeyDiagram</code>,{" "}
          <code>TreeDiagram</code>, <code>Treemap</code>,{" "}
          <code>CirclePack</code>, <code>OrbitDiagram</code>,{" "}
          <code>NetworkCustomChart</code>.
        </li>
        <li>
          <strong>Geo:</strong> <code>ChoroplethMap</code>,{" "}
          <code>ProportionalSymbolMap</code>, <code>FlowMap</code>,{" "}
          <code>DistanceCartogram</code>.
        </li>
        <li>
          <strong>Physics:</strong> charts using <code>StreamPhysicsFrame</code>{" "}
          render a settled SVG snapshot before the live simulation takes over.
        </li>
        <li>
          <strong>Realtime:</strong> <code>RealtimeLineChart</code>,{" "}
          <code>RealtimeHistogram</code>, <code>RealtimeSwarmChart</code>,{" "}
          <code>RealtimeWaterfallChart</code>, and <code>RealtimeHeatmap</code>{" "}
          render controlled snapshots when supplied with <code>data</code>.
        </li>
      </ul>

      <p>
        Realtime snapshots also work with <code>renderChart</code> from{" "}
        <code>semiotic/server</code>. React push mode is selected by omitting{" "}
        <code>data</code> and using a ref in a client component. Rows pushed
        after mounting are absent from the server snapshot. Passing{" "}
        <code>{"data={[]}"}</code> selects an empty controlled snapshot.
      </p>

      <CodeBlock
        code={`// app/dashboard/page.tsx — server component
// No "use client" needed. The chart emits SVG server-side, hydrates to
// canvas + interactivity on the client, with no hydration mismatch.
import { LineChart } from "semiotic/xy"

export default async function DashboardPage() {
  const data = await fetchRevenue()
  return (
    <main>
      <h1>Revenue</h1>
      <LineChart
        data={data}
        xAccessor="month"
        yAccessor="revenue"
        width={800}
        height={400}
      />
    </main>
  )
}`}
        language="tsx"
      />

      <p>
        The server and first hydration render use matching SVG layers for
        the scene and chart overlays. After the first commit, canvas replaces
        the scene layer and enables interaction; axes, legends, and annotations
        remain in the overlay. Pure client mounts start with canvas. The
        standalone SVG returned by <code>renderChart</code> is an export or
        manual placeholder, not the React tree used for automatic hydration.
      </p>

      <p>
        Tradeoffs:
      </p>

      <ul>
        <li>
          <strong>SVG paint is slower than canvas past ~5k marks.</strong>{" "}
          Dense snapshots add SVG serialization and browser paint work.
          Limit the supplied snapshot to the rows you need for initial display.
        </li>
        <li>
          <strong>First interaction waits on canvas mount.</strong> Hover
          and click handlers attach to the canvas, which exists only
          after hydration completes. The handoff paints canvas synchronously
          in a layout effect; summaries and table controls are present in
          the initial markup.
        </li>
        <li>
          <strong>Theme CSS variables resolve via the canvas DOM context.</strong>{" "}
          On the server there's no canvas to read computed styles from,
          so <code>var(--semiotic-*)</code> values fall back to whatever{" "}
          fallback is declared in the CSS or to the theme preset. Use
          explicit theme-prop values when you need tighter SSR/client
          color parity.
        </li>
        <li>
          <strong>Responsive charts re-layout once on hydration.</strong>{" "}
          The server doesn't know the consumer's container dimensions,
          so charts with <code>responsiveWidth</code> or{" "}
          <code>responsiveHeight</code> render server-side at their{" "}
          <code>width</code> / <code>height</code> defaults. On
          hydration, the <code>ResizeObserver</code> attaches and
          measures the actual container — if it differs from the
          default, the chart re-lays out once. Pin{" "}
          <code>width</code> / <code>height</code> explicitly when
          you can predict the layout, or accept the single-frame
          re-layout as the cost of doing responsive sizing under SSR.
        </li>
      </ul>

      <p>
        Hydration parity is enforced by a regression test{" "}
        (<code>StreamXYFrame.hydration.test.tsx</code>) that calls{" "}
        <code>renderToString</code> + <code>hydrateRoot</code> against the
        same component and asserts no React hydration mismatch warnings.
        If a future change makes the server output diverge from the first
        client render, the test fails before the regression ships.
      </p>

      <p>
        <strong>Animations behave correctly across the boundary.</strong>{" "}
        When a chart with <code>animate</code> enabled is hydrated from
        SSR, the intro animation is skipped — the server already
        painted the chart in its final state, and re-animating from
        blank when the canvas takes over would replay the introduction.
        Pure client mounts (no SSR) start with canvas and keep their intro animation.
        Subsequent data-change transitions animate normally in both
        modes.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="server-placeholder-pattern">Manual Placeholder Pattern</h2>

      <p>
        For a chart loaded with <code>{`{ ssr: false }`}</code>, pair{" "}
        <code>next/dynamic</code> with <code>semiotic/server</code>'s{" "}
        <code>renderChart</code> as the placeholder. The server emits a
        static SVG that's part of the initial HTML; the client wrapper
        renders the same placeholder until it has mounted, then swaps in
        the interactive chart in the same slot. This is useful when the live
        data source or chart configuration needs browser APIs.
      </p>

      <p>
        The placeholder SVG and client canvas use separate renderers. The
        client mount replaces the placeholder after hydration. The SVG supplies
        the initial display, while interaction waits for the chart to mount
        and compute its layout.
      </p>

      <p>
        The shape is two files: a server component that pre-renders the
        placeholder SVG and passes it down, and a client wrapper that
        gates on a <code>mounted</code> flag so the placeholder renders
        on the server (and on the first client render) and the
        interactive chart renders thereafter.
      </p>

      <CodeBlock
        code={`// app/dashboard/RevenueChart.tsx — client wrapper
"use client"
import { useEffect, useState } from "react"
import dynamic from "next/dynamic"

// Lazy-load the interactive chart on the client only.
const InteractiveChart = dynamic(
  () => import("semiotic/xy").then((m) => m.LineChart),
  { ssr: false },
)

interface Props {
  chartProps: { data: Array<{ month: string; revenue: number }>; xAccessor: string; yAccessor: string; width: number; height: number }
  placeholderSvg: string
}

export default function RevenueChart({ chartProps, placeholderSvg }: Props) {
  // \`mounted\` is false on the server and during the first client
  // render — the SVG placeholder is what gets emitted in both cases,
  // so React's hydration sees identical markup. After mount, swap to
  // the interactive chart in the same slot.
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])

  if (!mounted) {
    return (
      <div
        style={{ width: chartProps.width, height: chartProps.height }}
        dangerouslySetInnerHTML={{ __html: placeholderSvg }}
      />
    )
  }
  return <InteractiveChart {...chartProps} />
}`}
        language="tsx"
      />

      <CodeBlock
        code={`// app/dashboard/page.tsx — server component
import { renderChart } from "semiotic/server"
import RevenueChart from "./RevenueChart"

export default async function DashboardPage() {
  const data = await fetchRevenue()
  const chartProps = { data, xAccessor: "month", yAccessor: "revenue", width: 800, height: 400 }

  // Server-render the static SVG once. The wrapper renders it inline
  // during SSR and during the first client render, then replaces it
  // with the interactive chart on mount.
  const placeholderSvg = renderChart("LineChart", chartProps)

  return (
    <main>
      <h1>Revenue</h1>
      <RevenueChart chartProps={chartProps} placeholderSvg={placeholderSvg} />
    </main>
  )
}`}
        language="tsx"
      />

      <p>
        A few details worth knowing:
      </p>

      <ul>
        <li>
          The <code>mounted</code> flag is what gives you in-place
          replacement. The server bundle and the first client render
          emit the same SVG markup (so hydration matches), and the
          post-effect render swaps the subtree to the interactive
          chart. Only one of the two is in the DOM at any time.
        </li>
        <li>
          The placeholder <code>div</code> uses the same{" "}
          <code>width</code> and <code>height</code> as the chart so the
          interactive mount doesn't trigger a layout shift.
        </li>
        <li>
          Pass identical props to <code>renderChart</code> and{" "}
          <code>InteractiveChart</code>. Mismatch and the chart "jumps"
          on swap.
        </li>
        <li>
          For static / build-time pages this gives indexable chart SVG
          with no interactivity penalty. For dynamically-rendered pages
          the server pass runs on every request — fine for moderate
          traffic, but cache the SVG output if you're rendering the
          same chart many times.
        </li>
      </ul>

      <p>
        When the chart can render from serializable props, you can use
        automatic hydration by rendering it directly and removing the dynamic
        import, <code>placeholderSvg</code> prop, and <code>mounted</code> gate.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="static-svg-rendering">Static SVG Rendering on the Server</h2>

      <p>
        Sometimes you need chart output with no browser or client JavaScript.
        The renderer still uses React to produce static markup. Common use cases include:
      </p>

      <ul>
        <li>
          <strong>Static site generation</strong> — pre-render charts at build
          time for pages that don't need interactivity.
        </li>
        <li>
          <strong>OG / social preview images</strong> — generate an SVG chart,
          convert it to PNG with Sharp or Satori for social cards.
        </li>
        <li>
          <strong>Email</strong> — inline an SVG chart in an HTML email where
          JavaScript doesn't run.
        </li>
        <li>
          <strong>PDF reports</strong> — embed chart SVGs in server-generated
          PDF documents.
        </li>
        <li>
          <strong>API endpoints</strong> — return chart SVG from an API route
          for consumption by other services.
        </li>
      </ul>

      <p>
        Semiotic provides a <code>semiotic/server</code> entry point that runs
        the full data pipeline on the server and returns a plain SVG string.
        It uses the same calculation code as the client components, so the
        output matches what you'd see in the browser — minus interactivity.
      </p>

      <p>
        The synchronous SVG renderer uses React&apos;s browser-compatible static
        markup entry, available in both React 18 and React 19. Browser and
        edge build pipelines can import from
        <code>semiotic/server/edge</code> without a <code>react-dom/server</code>
        shim or source-rewrite plugin. Use <code>semiotic/server/node</code> when
        the same application also needs Node-only raster image or GIF export.
      </p>

      <h3 id="installation">Setup</h3>

      <p>
        The server entry point ships with the main <code>semiotic</code>{" "}
        package. No additional installation is needed. Just import from{" "}
        <code>semiotic/server</code>:
      </p>

      <CodeBlock
        code={`import {
  renderToStaticSVG,
  renderXYToStaticSVG,
  renderOrdinalToStaticSVG,
  renderNetworkToStaticSVG,
} from "semiotic/server"`}
        language="js"
      />

      <h3 id="rendering-an-xy-chart">Rendering an XY Chart</h3>

      <CodeBlock
        code={`import { renderXYToStaticSVG } from "semiotic/server"

const svg = renderXYToStaticSVG({
  size: [600, 400],
  lines: [
    {
      label: "Revenue",
      coordinates: [
        { month: 1, revenue: 120 },
        { month: 2, revenue: 210 },
        { month: 3, revenue: 180 },
        { month: 4, revenue: 350 },
      ],
    },
  ],
  xAccessor: "month",
  yAccessor: "revenue",
  lineStyle: () => ({ stroke: "#ac58e5", strokeWidth: 2 }),
  axes: [
    { orient: "left" },
    { orient: "bottom" },
  ],
})

// svg is a string like: "<svg xmlns=\\"http://www.w3.org/2000/svg\\" ...>...</svg>"
console.log(svg)`}
        language="js"
      />

      <p>
        The returned string is a complete, self-contained SVG document that can
        be written to a file, embedded in HTML, or piped to an image converter.
      </p>

      <h3 id="rendering-an-ordinal-chart">Rendering an Ordinal Chart</h3>

      <CodeBlock
        code={`import { renderOrdinalToStaticSVG } from "semiotic/server"

const svg = renderOrdinalToStaticSVG({
  size: [500, 300],
  data: [
    { region: "North", sales: 420 },
    { region: "South", sales: 310 },
    { region: "East", sales: 580 },
    { region: "West", sales: 290 },
  ],
  oAccessor: "region",
  rAccessor: "sales",
  type: "bar",
  style: () => ({ fill: "#E0488B" }),
  axes: [{ orient: "left" }],
})`}
        language="js"
      />

      <h3 id="rendering-a-network-chart">Rendering a Network Chart</h3>

      <CodeBlock
        code={`import { renderNetworkToStaticSVG } from "semiotic/server"

const svg = renderNetworkToStaticSVG({
  size: [500, 500],
  nodes: [
    { id: "A" }, { id: "B" }, { id: "C" }, { id: "D" },
  ],
  edges: [
    { source: "A", target: "B" },
    { source: "B", target: "C" },
    { source: "C", target: "D" },
    { source: "A", target: "D" },
  ],
  networkType: { type: "force", iterations: 300 },
  nodeStyle: () => ({ fill: "#ac58e5", stroke: "#fff" }),
  edgeStyle: () => ({ stroke: "#ccc" }),
})`}
        language="js"
      />

      <h3 id="generic-entry-point">Generic Entry Point</h3>

      <p>
        If you're building a dynamic system that renders different chart types
        based on configuration, use the generic <code>renderToStaticSVG</code>{" "}
        function. It accepts a frame type string as the first argument:
      </p>

      <CodeBlock
        code={`import { renderToStaticSVG } from "semiotic/server"

// chartConfig.type is "xy" | "ordinal" | "network"
const svg = renderToStaticSVG(chartConfig.type, chartConfig.props)`}
        language="js"
      />

      <h3 id="render-evidence">Render Evidence</h3>

      <p>
        <code>renderChartWithEvidence</code> returns the SVG <em>plus</em> a
        machine-readable account of what actually rendered, computed from the
        same scene graph the SVG converter walks: mark counts by scene type,
        resolved axis domains, an <code>empty</code> flag, category/node/edge
        counts, the annotation count, and the accessible name. A non-visual
        caller — an agent repair loop, a CI assertion, a report pipeline —
        checks <code>evidence.empty</code> or <code>evidence.markCount</code>{" "}
        instead of parsing SVG, and a chart that silently rendered zero data
        marks becomes a detectable condition rather than a blank image. The
        MCP <code>renderChart</code> tool returns the same block alongside its
        SVG/PNG output.
      </p>

      <CodeBlock
        code={`import { renderChartWithEvidence } from "semiotic/server"

const { svg, evidence } = renderChartWithEvidence("BarChart", {
  data, categoryAccessor: "product", valueAccessor: "units", title: "Sales",
})

evidence.markCount        // 3 — data marks in the rendered scene
evidence.markCountByType  // { rect: 3 }
evidence.empty            // false — EMPTY_SCENE appears in warnings when true
evidence.categories       // ["Widget", "Gadget", "Sprocket"]
evidence.yDomain          // [0, 682] — the resolved scale domain
evidence.ariaLabel        // "Sales"`}
        language="js"
      />

      {/* -------------------------------------------------------------- */}
      <h2 id="nextjs-examples">Next.js Integration Examples</h2>

      <h3 id="static-chart-in-page">Pre-Rendered Chart in a Page</h3>

      <p>
        Use <code>renderToStaticSVG</code> inside a Server Component to embed a
        chart that loads with zero client JavaScript:
      </p>

      <CodeBlock
        code={`// app/report/page.tsx — Server Component (no "use client")
import { renderOrdinalToStaticSVG } from "semiotic/server"

export default async function ReportPage() {
  const metrics = await db.getQuarterlyMetrics()

  const chartSvg = renderOrdinalToStaticSVG({
    size: [600, 300],
    data: metrics,
    oAccessor: "quarter",
    rAccessor: "revenue",
    type: "bar",
    style: () => ({ fill: "#4e79a7" }),
    axes: [{ orient: "left", tickFormat: d => "$" + d }],
  })

  return (
    <main>
      <h1>Q4 Report</h1>
      <div dangerouslySetInnerHTML={{ __html: chartSvg }} />
    </main>
  )
}`}
        language="jsx"
      />

      <p>
        The chart renders during build (for static pages) or on each request
        (for dynamic pages) with no client-side hydration cost.
      </p>

      <h3 id="og-image-route">OG Image API Route</h3>

      <p>
        Generate social preview images from chart SVGs in an API route. Combine
        with a library like <code>sharp</code> or <code>@vercel/og</code> to
        convert the SVG to PNG:
      </p>

      <CodeBlock
        code={`// app/api/chart-image/route.ts
import { renderXYToStaticSVG } from "semiotic/server"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const metric = searchParams.get("metric") || "pageviews"

  const data = await fetchTimeSeries(metric)

  const svg = renderXYToStaticSVG({
    size: [1200, 630],
    lines: [{ coordinates: data }],
    xAccessor: "date",
    yAccessor: "value",
    lineStyle: () => ({
      stroke: "#4e79a7",
      strokeWidth: 3,
      fill: "none",
    }),
    margin: { top: 40, right: 40, bottom: 60, left: 80 },
  })

  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml" },
  })
}`}
        language="tsx"
      />

      {/* -------------------------------------------------------------- */}
      <h2 id="what-is-included">What's Included in Static Output</h2>

      <p>
        The server renderer runs the exact same data pipeline as the client
        components. The output SVG includes:
      </p>

      <ul>
        <li>
          All data marks — lines, areas, bars, points, nodes, edges, summaries,
          connectors
        </li>
        <li>Axes and tick marks</li>
        <li>Legends, supported annotations, and SVG graphics/overlays</li>
        <li>Frame title and accessible descriptions</li>
        <li>SVG filter definitions (matte, clip paths)</li>
      </ul>

      <h3 id="what-is-excluded">What's Excluded</h3>

      <p>
        Static SVG rendering intentionally excludes browser-dependent features
        that have no meaning in a static context:
      </p>

      <ul>
        <li>
          <strong>Tooltips and hover behavior</strong> — no mouse events in
          static SVG.
        </li>
        <li>
          <strong>Interaction layer</strong> — brushing, clicking, voronoi hover
          regions.
        </li>
        <li>
          <strong>A live canvas</strong> — retained scene marks are serialized
          as SVG, including marks that use canvas in the browser.
        </li>
        <li>
          <strong>DOM measurements and live HTML controls</strong> — built-in
          annotations, including <code>frame-text</code>, work in static output.
          Browser-only measurement hooks and interactive controls do not run.
        </li>
        <li>
          <strong>Responsive sizing</strong> — you must provide an explicit{" "}
          <code>size</code> prop; <code>StreamXYFrame</code> responsive mode and friends are
          client-only.
        </li>
        <li>
          <strong>Keyboard navigation</strong> — accessibility features that
          require focus management.
        </li>
      </ul>

      <p>
        If you need interactivity, use the standard client components.
        The server renderer is designed for the "static snapshot" use case.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="props-reference">Props</h2>

      <p>
        <code>renderChart</code> takes high-level chart props. The lower-level
        <code> renderXYToStaticSVG</code>, <code>renderOrdinalToStaticSVG</code>,
        and <code>renderNetworkToStaticSVG</code> take the corresponding frame
        props. Family-specific support follows the renderer's contract; browser
        event handlers and controls do not become interactive SVG features.
      </p>

      <p>
        A few props behave differently or are ignored in server rendering:
      </p>

      <ul>
        <li>
          <code>width</code>/<code>height</code> for high-level charts, or
          <code> size</code> for frame functions — provide explicit dimensions
          for predictable output. There is no host DOM to measure.
        </li>
        <li>
          <code>hoverAnnotation</code>, <code>customHoverBehavior</code>,{" "}
          <code>customClickBehavior</code> — ignored (no interaction layer).
        </li>
        <li>
          Browser canvas flags do not remove marks from the retained scene's
          SVG export.
        </li>
        <li>
          <code>tooltipContent</code> — ignored (no tooltip layer).
        </li>
      </ul>

      {/* -------------------------------------------------------------- */}
      <h2 id="api-summary">API Summary</h2>

      <CodeBlock
        code={`import {
  renderToStaticSVG,
  renderXYToStaticSVG,
  renderOrdinalToStaticSVG,
  renderNetworkToStaticSVG,
} from "semiotic/server"

// Generic — pass frame type as first argument
renderToStaticSVG("xy", xyFrameProps)        // => string
renderToStaticSVG("ordinal", ordinalProps)   // => string
renderToStaticSVG("network", networkProps)   // => string

// Convenience — typed, no frame type argument needed
renderXYToStaticSVG(xyFrameProps)            // => string
renderOrdinalToStaticSVG(ordinalProps)       // => string
renderNetworkToStaticSVG(networkProps)       // => string`}
        language="ts"
      />

      <p>
        All functions are synchronous and return a complete SVG string.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="ssr-gallery">SSR Output Gallery</h2>

      <p>
        See the <Link to="/ssr-gallery">SSR Gallery</Link> for live examples of
        every chart type rendered using <code>renderToStaticSVG</code>. Each
        chart includes the exact code that produced it, so you can copy and
        adapt for your own server rendering needs.
      </p>

      {/* -------------------------------------------------------------- */}
      <h2 id="related">Related</h2>

      <ul>
        <li>
          <Link to="/frames/xy-frame">StreamXYFrame</Link> — full API reference for
          XY chart props
        </li>
        <li>
          <Link to="/frames/ordinal-frame">StreamOrdinalFrame</Link> — full API
          reference for ordinal chart props
        </li>
        <li>
          <Link to="/frames/network-frame">StreamNetworkFrame</Link> — full API
          reference for network chart props
        </li>
        <li>
          <Link to="/features/responsive">Responsive</Link> — client-side
          responsive sizing (not available in server rendering)
        </li>
      </ul>
    </PageLayout>
  )
}
