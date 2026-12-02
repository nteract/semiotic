import React from "react"
import {
  AreaChart,
  BarChart,
  DonutChart,
  LineChart,
  Scatterplot,
  ThemeProvider,
  Treemap,
  dataStateLegend,
  useTheme,
} from "semiotic"
import { TemporalHistogram } from "semiotic/realtime"
import { Link } from "react-router-dom"

import LiveExample from "../../components/LiveExample"
import CodeBlock from "../../components/CodeBlock"
import PageLayout from "../../components/PageLayout"

const BLUE = "#3366ff"
const TEAL = "#1f7a8c"
const MAGENTA = "#b5446e"

// ── Sample data ─────────────────────────────────────────────────────────────

const months = [
  { month: "Mar", orders: 41, state: "settled" },
  { month: "Apr", orders: 46, state: "settled" },
  { month: "May", orders: 49, state: "settled" },
  { month: "Jun", orders: 38, state: "pending" },
  { month: "Jul", orders: 63, state: "projected" },
  { month: "Aug", orders: 68, state: "projected" },
]

const NOW = 8
const signups = Array.from({ length: 13 }, (_, week) => [
  { week, plan: "Team", value: Math.round(22 + 36 * (1 - Math.exp(-week / 3.2))) },
  { week, plan: "Solo", value: Math.round(14 + week * 2.1) },
]).flat()

const usage = Array.from({ length: 13 }, (_, week) => ({
  week,
  value: Math.round(30 + 26 * Math.sin(week / 2.6) + week * 3),
}))

const trials = [
  { spend: 12, signups: 18, state: "settled" },
  { spend: 18, signups: 26, state: "settled" },
  { spend: 25, signups: 31, state: "settled" },
  { spend: 31, signups: 44, state: "settled" },
  { spend: 38, signups: 47, state: "pending" },
  { spend: 44, signups: 52, state: "pending" },
  { spend: 52, signups: 61, state: "projected" },
  { spend: 60, signups: 66, state: "projected" },
  { spend: 68, signups: 74, state: "projected" },
]

const pipeline = [
  { stage: "Closed", value: 52, state: "settled" },
  { stage: "In review", value: 14, state: "pending" },
  { stage: "Expected", value: 34, state: "projected" },
]

const capacity = {
  name: "Capacity",
  children: [
    { name: "In use", value: 48, state: "settled" },
    { name: "Provisioning", value: 14, state: "pending" },
    { name: "Planned Q3", value: 22, state: "projected" },
    { name: "Planned Q4", value: 16, state: "projected" },
  ],
}

// Requests per minute for four hours; the last hour is an estimate.
const MINUTE = 60_000
const START = Date.UTC(2026, 10, 30, 10, 0)
const CUT = START + 180 * MINUTE
const requests = Array.from({ length: 240 }, (_, i) => ({
  time: START + i * MINUTE,
  value: 140 + 40 * Math.cos(i / 45) + (i > 180 ? (i - 180) * 0.9 : 0) + ((i * 29) % 9),
}))

const byState = [
  { when: { field: "state", eq: "pending" }, style: { dataState: "pending" } },
  { when: { field: "state", eq: "projected" }, style: { dataState: "projected" } },
]
const afterNow = [{ when: { axis: "x", gte: NOW }, style: { dataState: "projected" } }]

/**
 * A look set with nothing in common with the defaults: crosses that pulse for
 * pending data, triangles under a dotted outline for projections.
 */
const OWN_LOOKS = {
  pending: {
    fill: {
      fillPattern: { cell: "cross", pitch: 8, size: 6, opacity: { from: 1, to: 0.4, direction: "up" }, motion: true },
      fillOpacity: 0.2,
    },
  },
  projected: {
    fill: {
      fillPattern: { cell: "triangle", pitch: 9, size: 6 },
      fillOpacity: 0,
      stroke: "mark",
      strokeWidth: 1.5,
      strokeDasharray: "1 3",
    },
  },
}

const rulesCode = `styleRules={[
  { when: { field: "state", eq: "pending" },   style: { dataState: "pending" } },
  { when: { field: "state", eq: "projected" }, style: { dataState: "projected" } },
]}`

const splitCode = `<LineChart
  data={signups}
  xAccessor="week"
  yAccessor="value"
  lineBy="plan"
  colorBy="plan"
  // One rule on the x axis: each series is settled before week 8, projected after.
  styleRules={[{ when: { axis: "x", gte: 8 }, style: { dataState: "projected" } }]}
  legend={dataStateLegend({ states: ["settled", "projected"], mark: "line" })}
  description="Weekly signups by plan. Lines are dashed from week 8 on, where they are projected."
/>`

const overrideCode = `// Keys the rules set win over what the state implies.
{ style: { dataState: "projected", stroke: "none" } }          // the grid, no outline
{ style: { dataState: "projected", strokeDasharray: "2 2" } }  // your own dash
{ style: { dataState: "projected", fill: "#b5446e" } }         // drawn in this color
{ style: { dataState: "pending", fillPattern: "grid" } }       // your own texture

// A later rule resets an earlier one.
{ when: { field: "audited", eq: true }, style: { dataState: "settled" } }`

const themeCode = `import { ThemeProvider, useTheme, dataStateLegend } from "semiotic"

// A look replaces the default for one state and one mark type (fill, line,
// point); everything you leave out keeps the default.
const looks = {
  pending: {
    fill: {
      fillPattern: { cell: "cross", pitch: 8, size: 6, opacity: { from: 1, to: 0.4, direction: "up" }, motion: true },
      fillOpacity: 0.2,
    },
  },
  projected: {
    fill: { fillPattern: { cell: "triangle", pitch: 9, size: 6 }, fillOpacity: 0, stroke: "mark", strokeWidth: 1.5, strokeDasharray: "1 3" },
  },
}

function Chart() {
  const theme = useTheme()
  return (
    <ThemeProvider theme={{ ...theme, dataStates: looks }}>
      <BarChart data={months} categoryAccessor="month" valueAccessor="orders" styleRules={byState} />
    </ThemeProvider>
  )
}

// Server renders take the same field: renderChart("BarChart", { ...props, theme: { dataStates: looks } })`

const zonesCode = `<TemporalHistogram
  data={requests}
  timeAccessor="time"
  valueAccessor="value"
  aggregation="mean"                       // a rate: average the readings in each bar
  binSize={[1, 5, 10, 15, 30, 60].map((minutes) => minutes * 60_000)}
  xZones={[
    { to: now, label: "Recorded" },        // most of the span ...
    { label: "Estimate", focus: true },    // ... and the hour that matters, given room
  ]}
  styleRules={[{ when: { field: "zone", eq: "Estimate" }, style: { dataState: "projected" } }]}
/>`

const legendCode = `import { dataStateLegend } from "semiotic"

// Charts with a legend prop add the key after their own legend.
<LineChart legend={dataStateLegend({ states: ["settled", "projected"], mark: "line" })} ... />
<TemporalHistogram legend={dataStateLegend()} ... />

// On other charts, pass it as the frame's legend.
<BarChart frameProps={{ legend: dataStateLegend() }} ... />
<Scatterplot frameProps={{ legend: dataStateLegend({ mark: "point", labels: { pending: "In review" } }) }} ... />

// A theme with its own looks draws its own swatches.
dataStateLegend({ swatches: { projected: ({ color, size }) => <rect width={size} height={size} fill="none" stroke={color} strokeDasharray="1 3" /> } })`

const cell = { padding: "8px 12px", borderBottom: "1px solid var(--surface-3)", textAlign: "left" }

/** The bar example under a theme that supplies its own looks. */
function OwnLooksExample() {
  const theme = useTheme()
  return (
    <ThemeProvider theme={{ ...theme, dataStates: OWN_LOOKS }}>
      <BarChart
        data={months}
        categoryAccessor="month"
        valueAccessor="orders"
        color={TEAL}
        height={300}
        barPadding={36}
        styleRules={byState}
        description="Orders by month under a theme with its own looks. June is pending; July and August are projected."
      />
    </ThemeProvider>
  )
}

export default function DataStatesPage() {
  return (
    <PageLayout
      title="Data States"
      breadcrumbs={[
        { label: "Features", path: "/features" },
        { label: "Data States", path: "/features/data-states" },
      ]}
      prevPage={{ title: "Fill Patterns", path: "/features/fill-patterns" }}
      nextPage={{ title: "Perspective", path: "/features/perspective" }}
    >
      <p>
        Some of the numbers on a chart are final. Some are still arriving and may change. Some are
        estimated. A reader should be able to tell which is which without a caption, and a chart
        should draw them the same way every time.
      </p>
      <p>
        <code>dataState</code> is one style key with three values: <code>&quot;settled&quot;</code>,{" "}
        <code>&quot;pending&quot;</code> and <code>&quot;projected&quot;</code>. You say which data is in which
        state; each mark type draws that state in its own way, in the mark&apos;s own color. The looks
        are defaults: a theme can replace any of them.
      </p>

      <h2 id="bars">States on bars</h2>
      <p>
        Set the state in a <Link to="/features/style-rules">style rule</Link>. Settled months stay
        solid. The pending month is a grid of squares shaded from full strength at the bottom to faint
        at the top, and it pulses on a running chart. Projected months are the same grid, held still,
        inside a dashed outline.
      </p>
      <LiveExample
        type={BarChart}
        title="Settled, pending and projected months"
        startHidden={false}
        frameProps={{
          data: months,
          categoryAccessor: "month",
          valueAccessor: "orders",
          color: BLUE,
          height: 300,
          barPadding: 36,
          styleRules: byState,
          frameProps: { legend: dataStateLegend({ color: BLUE }) },
          description:
            "Orders by month. March to May are settled. June is pending. July and August are projected.",
        }}
        overrideProps={{ data: "months", styleRules: "byState", frameProps: "{ legend: dataStateLegend({ color: BLUE }) }" }}
      />
      <CodeBlock code={rulesCode} language="jsx" />

      <h2 id="looks">What each mark draws</h2>
      <p>
        The state never changes a mark&apos;s color, so a projected series still reads as the series it
        continues.
      </p>
      <table style={{ borderCollapse: "collapse", margin: "12px 0 20px", fontSize: 14 }}>
        <thead>
          <tr>
            <th style={cell}>Mark</th>
            <th style={cell}>settled</th>
            <th style={cell}>pending</th>
            <th style={cell}>projected</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={cell}>Bars, areas, wedges, cells, nodes, regions</td>
            <td style={cell}>solid</td>
            <td style={cell}>shaded grid, pulsing</td>
            <td style={cell}>shaded grid, dashed outline</td>
          </tr>
          <tr>
            <td style={cell}>Lines</td>
            <td style={cell}>solid</td>
            <td style={cell}>faded</td>
            <td style={cell}>dashed</td>
          </tr>
          <tr>
            <td style={cell}>Points</td>
            <td style={cell}>filled</td>
            <td style={cell}>faint</td>
            <td style={cell}>light fill, dashed outline</td>
          </tr>
        </tbody>
      </table>
      <p>
        Pictograms, heat cells and candlesticks have no look for a state and are drawn as usual.
      </p>

      <p>
        With <code>gradientFill</code>, a pending area shows its gradient at 30% strength and
        a projected area has a clear interior beneath its texture. Stops without a color inherit
        the series color. A gradient bar uses its first stop color for the state texture and outline.
        Set <code>fill</code> in a matching style rule or in <code>frameProps.pieceStyle</code>
        to choose their color. The piece style takes precedence when both set a fill.
      </p>

      <h2 id="lines">A line that becomes a projection</h2>
      <p>
        A line is one mark per series, so a rule cannot restyle part of it the way it restyles one
        bar. A rule on the x axis can: it names a position, and the chart splits each series there.
        Hover, the legend and the data table still treat each series as one.
      </p>
      <LiveExample
        type={LineChart}
        title="Settled to week 8, projected after"
        startHidden={false}
        frameProps={{
          data: signups,
          xAccessor: "week",
          yAccessor: "value",
          lineBy: "plan",
          colorBy: "plan",
          colorScheme: [BLUE, TEAL],
          height: 300,
          styleRules: afterNow,
          legend: dataStateLegend({ states: ["settled", "projected"], mark: "line" }),
          description:
            "Weekly signups by plan. Lines are dashed from week 8 on, where they are projected.",
        }}
        overrideProps={{ data: "signups", styleRules: "afterNow" }}
      />
      <CodeBlock code={splitCode} language="jsx" />
      <p>
        The same rule splits an area: the fill becomes the shaded grid and its top line a dash.
      </p>
      <LiveExample
        type={AreaChart}
        title="An area, settled then projected"
        frameProps={{
          data: usage,
          xAccessor: "week",
          yAccessor: "value",
          color: MAGENTA,
          height: 280,
          styleRules: afterNow,
          description: "Weekly usage. From week 8 on the area is projected, drawn as a shaded grid.",
        }}
        overrideProps={{ data: "usage", styleRules: "afterNow" }}
      />

      <h2 id="points">Points, wedges and cells</h2>
      <LiveExample
        type={Scatterplot}
        title="Projected points are outlined; pending points are faint"
        frameProps={{
          data: trials,
          xAccessor: "spend",
          yAccessor: "signups",
          color: BLUE,
          pointRadius: 6,
          height: 300,
          styleRules: byState,
          frameProps: { legend: dataStateLegend({ color: BLUE, mark: "point" }) },
          description: "Signups against spend. The two faint points are pending; the three outlined points are projected.",
        }}
        overrideProps={{ data: "trials", styleRules: "byState" }}
      />
      <LiveExample
        type={DonutChart}
        title="Shares of a total by state"
        frameProps={{
          data: pipeline,
          categoryAccessor: "stage",
          valueAccessor: "value",
          colorBy: "stage",
          colorScheme: [BLUE, TEAL, MAGENTA],
          height: 300,
          styleRules: byState,
          description: "Sales pipeline: closed is settled, in review is pending, and the rest is projected.",
        }}
        overrideProps={{ data: "pipeline", styleRules: "byState" }}
      />
      <LiveExample
        type={Treemap}
        title="Capacity in use, being provisioned, and planned"
        frameProps={{
          data: capacity,
          valueAccessor: "value",
          colorBy: "name",
          height: 300,
          styleRules: byState,
          description: "Capacity by status. Provisioning is pending; the two planned blocks are projected.",
        }}
        overrideProps={{ data: "capacity", styleRules: "byState" }}
      />

      <h2 id="override">When one chart wants something else</h2>
      <p>
        A state fills in what you did not say. Any key the rules set themselves wins, and{" "}
        <code>fill</code> is always the color the state is drawn in.
      </p>
      <CodeBlock code={overrideCode} language="jsx" />

      <h2 id="own-looks">Supplying your own looks</h2>
      <p>
        A design system usually has its own way of drawing data that is not final. Give the theme a{" "}
        <code>dataStates</code> table: for any state and mark type, a look made of the same keys the
        defaults use (a <Link to="/features/fill-patterns">fill pattern</Link>, opacities, an outline
        in the mark&apos;s color, a dash, a point&apos;s size). Every chart under that theme draws it, on
        canvas, in static SVG and in <code>renderChart</code>, and keys a style rule sets still win.
      </p>
      <OwnLooksExample />
      <CodeBlock code={themeCode} language="jsx" />
      <p>
        A look&apos;s fill pattern can animate its cells itself: set <code>motion: {"{ amount: 0 }"}</code>{" "}
        to switch off the built-in pulse, and a <code>cell</code> function receives the chart&apos;s clock
        as <code>time</code> (0 in static renders and under reduced motion). Pills and meters read
        CSS variables (<code>--semiotic-data-state-pending-background</code> and the like), so a page
        can restyle them to match.
      </p>

      <h2 id="motion">Pending data moves, a little</h2>
      <p>
        On canvas a pending mark&apos;s grid pulses, redrawn about fifteen times a second. That is the
        only thing a state animates. It stops when the reader asks for reduced motion, when the chart
        is <code>paused</code>, and when the tab is hidden; a server render, a static export and a
        print draw the grid at rest. The texture is a{" "}
        <Link to="/features/fill-patterns">fill pattern</Link>, so <code>fillPattern: &quot;pulse&quot;</code>{" "}
        gives you the same look without the state, and <code>motion</code> on any pattern makes it
        pulse.
      </p>

      <h2 id="zones">Giving the estimate room</h2>
      <p>
        The part of a time series that matters is often its shortest: the last few minutes, or the
        next hour. <code>xZones</code> on <code>TemporalHistogram</code> and{" "}
        <code>RealtimeHistogram</code> splits the time axis into zones that share the width by
        weight, not by span. Each zone picks its own bar size from a ladder, each bar reports its
        zone, and a rule can set a state by zone.
      </p>
      <LiveExample
        type={TemporalHistogram}
        title="Three recorded hours and an estimated hour, sharing the axis"
        startHidden={false}
        frameProps={{
          data: requests,
          timeAccessor: "time",
          valueAccessor: "value",
          aggregation: "mean",
          binSize: [1, 5, 10, 15, 30, 60].map((minutes) => minutes * MINUTE),
          xZones: [{ to: CUT, label: "Recorded" }, { label: "Estimate", focus: true }],
          barWidth: 0.62,
          roundedTop: 6,
          fill: TEAL,
          height: 300,
          styleRules: [{ when: { field: "zone", eq: "Estimate" }, style: { dataState: "projected" } }],
          description:
            "Requests per minute over four hours. The first three are recorded; the last hour is an estimate and is given most of the width.",
        }}
        overrideProps={{ data: "requests" }}
      />
      <CodeBlock code={zonesCode} language="jsx" />

      <h2 id="legend">A key for the states</h2>
      <p>
        <code>dataStateLegend()</code> returns a legend group that explains the looks. On charts
        with a <code>legend</code> prop (<code>LineChart</code>, <code>Heatmap</code>,{" "}
        <code>ChoroplethMap</code> and the realtime charts) it follows the chart&apos;s own legend. On
        the others, pass it as <code>frameProps.legend</code>, where it stands in for the legend.
        Either way it takes no part in legend hover or isolation, because a state is not a series.
        A theme with its own looks passes <code>swatches</code> to draw them.
      </p>
      <CodeBlock code={legendCode} language="jsx" />

      <h2 id="accessibility">Say it in words too</h2>
      <p>
        A texture or a dash is a look. A reader using a screen reader, or one who cannot tell the
        textures apart, needs the same fact in text: put it in <code>description</code> or{" "}
        <code>summary</code> (&quot;Bars after June are projected&quot;). The{" "}
        <Link to="/accessibility/accessibility-audit">accessibility audit</Link> warns when a
        chart sets a pending or projected state and has neither, and treats a pending state as motion
        the reader may want to stop.
      </p>
    </PageLayout>
  )
}
