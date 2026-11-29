import React, { useEffect, useMemo, useState } from "react"
import {
  AreaChart,
  BarChart,
  DonutChart,
  ForceDirectedGraph,
  StackedAreaChart,
  StackedBarChart,
} from "semiotic"
import { ChoroplethMap, resolveReferenceGeography } from "semiotic/geo"
import { Glyph, fillRegionFromPath, layoutCellGrid } from "semiotic/recipes"
import { Link } from "react-router-dom"

import LiveExample from "../../components/LiveExample"
import CodeBlock from "../../components/CodeBlock"
import PageLayout from "../../components/PageLayout"

const BLUE = "#3366ff"
const TEAL = "#255f7d"
const MAGENTA = "#b5446e"

// ── Sample data ─────────────────────────────────────────────────────────────

const monthlyBars = [
  { month: "Mar", value: 41 },
  { month: "Apr", value: 46 },
  { month: "May", value: 49 },
  { month: "Jun", value: 63, projected: true },
  { month: "Jul", value: 68, projected: true },
]

// May is partly in: the bar is the actual so far plus the projected remainder.
const stackedBars = [
  { month: "Apr", part: "Actual", value: 46 },
  { month: "May", part: "Actual", value: 49 },
  { month: "May", part: "Projected", value: 8 },
  { month: "Jun", part: "Projected", value: 63 },
]

const NOW = 8
const signups = Array.from({ length: 13 }, (_, month) => ({
  month,
  value: month <= NOW ? Math.round(18 + 40 * (1 - Math.exp(-month / 3))) : Math.round(56 - (month - NOW) * 3.2),
}))

const stackedSeries = Array.from({ length: 13 }, (_, month) => [
  { month, region: "East", value: 30 + month * 1.6 },
  { month, region: "West", value: 22 + month * 2.4 },
]).flat()

const forecastSlices = [
  { category: "Booked", value: 52 },
  { category: "Committed", value: 23 },
  { category: "Forecast", value: 25 },
]

const serviceNodes = [
  { id: "gateway", state: "live", weight: 22 },
  { id: "auth", state: "live", weight: 16 },
  { id: "orders", state: "live", weight: 18 },
  { id: "ledger", state: "planned", weight: 20 },
  { id: "search", state: "planned", weight: 16 },
  { id: "reports", state: "live", weight: 14 },
]
const serviceEdges = [
  { source: "gateway", target: "auth" },
  { source: "gateway", target: "orders" },
  { source: "orders", target: "ledger" },
  { source: "gateway", target: "search" },
  { source: "ledger", target: "reports" },
]

const headcount = [
  { team: "Design", people: 6 },
  { team: "Platform", people: 11 },
  { team: "Support", people: 8 },
]

const tickets = [
  { queue: "Billing", total: 80, resolved: 0.75 },
  { queue: "Access", total: 64, resolved: 0.4 },
  { queue: "Shipping", total: 92, resolved: 0.9 },
]

const PERSON = {
  viewBox: [18, 40],
  parts: [{ d: "M9 2a4 4 0 1 1 0 8a4 4 0 0 1 0-8zM3 13h12v13h-2.5v12h-2.6V27H8.1v11H5.5V26H3z" }],
}

const dashedGrid = { fillPattern: "grid", strokeDasharray: "4 3" }

// ── Stable 0–100 value per country, so the map does not reshuffle ───────────

function seededValue(key) {
  let hash = 2166136261
  const text = String(key)
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 101
}

function PendingRegionsMap() {
  const [areas, setAreas] = useState(null)
  useEffect(() => {
    let alive = true
    resolveReferenceGeography("world-110m")
      .then((features) => {
        if (!alive) return
        setAreas(
          features.map((feature) => {
            const value = seededValue(feature.id ?? feature.properties?.name ?? "")
            return { ...feature, properties: { ...feature.properties, value, pending: value > 62 } }
          }),
        )
      })
      .catch((error) => console.error("Failed to load world map:", error))
    return () => {
      alive = false
    }
  }, [])
  if (!areas) {
    return (
      <div
        style={{
          height: 380,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-secondary, #667)",
          border: "1px solid var(--semiotic-border, #ddd)",
          borderRadius: 8,
        }}
      >
        Loading world map…
      </div>
    )
  }
  return (
    <div style={{ border: "1px solid var(--semiotic-border, #ddd)", borderRadius: 8, overflow: "hidden" }}>
      <ChoroplethMap
        areas={areas}
        valueAccessor="value"
        colorScheme="blues"
        projection="equalEarth"
        styleRules={[
          {
            when: (d) => d.properties?.pending === true,
            style: { fillPattern: { pitch: 4, size: 2.5 } },
          },
        ]}
        tooltip
        width={680}
        height={380}
        title="Survey coverage by country"
        description="A world map shaded by survey value. Countries whose results are still pending are drawn as a grid of small squares in their own shade."
      />
    </div>
  )
}

// ── layoutCellGrid: the same layout as positioned cells ─────────────────────

const HEART = "M100 172C40 128 16 96 16 62C16 34 38 16 60 16C78 16 92 26 100 42C108 26 122 16 140 16C162 16 184 34 184 62C184 96 160 128 100 172Z"

function CellGridDemo() {
  const { cells, size } = useMemo(
    () => layoutCellGrid(fillRegionFromPath(HEART), { pitch: [12, 22], size: 18, shape: PERSON }),
    [],
  )
  const supporters = Math.round(cells.length * 0.68)
  return (
    <figure style={{ margin: "16px 0" }}>
      <svg
        viewBox="0 0 200 188"
        width={300}
        role="img"
        aria-label={`${supporters} of ${cells.length} people highlighted, arranged in the shape of a heart`}
      >
        <path d={HEART} fill="none" stroke="var(--semiotic-border, #c9ced6)" strokeDasharray="4 3" />
        {cells.map((cell, i) => (
          <Glyph
            key={`${cell.col}-${cell.row}`}
            def={PERSON}
            size={size}
            // Glyph places its top-left corner; a cell gives the center.
            x={cell.x - (size * PERSON.viewBox[0]) / PERSON.viewBox[1] / 2}
            y={cell.y - size / 2}
            color={i < supporters ? BLUE : "#c9ced6"}
          />
        ))}
      </svg>
      <figcaption style={{ color: "var(--text-secondary, #667)", fontSize: 13 }}>
        {cells.length} whole pictograms fit the outline; none is cut by it.
      </figcaption>
    </figure>
  )
}

export default function FillPatternsPage() {
  return (
    <PageLayout
      title="Fill Patterns"
      breadcrumbs={[
        { label: "Features", path: "/features" },
        { label: "Fill Patterns", path: "/features/fill-patterns" },
      ]}
      prevPage={{ title: "Style Rules & Labels", path: "/features/style-rules" }}
      nextPage={{ title: "Data States", path: "/features/data-states" }}
    >
      <p>
        A mark's <code>fill</code> is its color. <code>fillPattern</code> says how that color is
        laid down: as a solid, or as a lattice of small cells, each holding one square, dot,
        symbol, or pictogram. The common use is projected data: the same color as the series it
        continues, drawn as a grid of cells so it reads as not yet final.
      </p>
      <p>
        Two things set it apart from a repeating texture. A cell is drawn whole or not at all, so
        no cell is ever cut by the edge of its mark. And it works on every shape (bars, areas,
        wedges, network nodes, map regions, physics bodies), on canvas and in server-rendered SVG,
        from one declaration.
      </p>

      <h2 id="projected-bars">Projected bars</h2>
      <p>
        Add <code>fillPattern</code> in a <Link to="/features/style-rules">style rule</Link>. The
        rule does not restate a color: the bar keeps the color it already had. A dashed outline is
        the usual companion, and <code>strokeDasharray</code> now applies to bar, area, wedge,
        point, and node outlines.
      </p>
      <LiveExample
        type={BarChart}
        title="Measured months solid, projected months as a grid"
        startHidden={false}
        frameProps={{
          data: monthlyBars,
          categoryAccessor: "month",
          valueAccessor: "value",
          color: BLUE,
          height: 300,
          barPadding: 40,
          styleRules: [
            {
              when: { field: "projected", eq: true },
              style: { fillPattern: "grid", stroke: BLUE, strokeDasharray: "4 3" },
            },
          ],
        }}
        overrideProps={{ data: "monthlyBars" }}
      />
      <p>
        A month that is partly in is two stacked pieces: what has been measured, and the projected
        remainder on top.
      </p>
      <LiveExample
        type={StackedBarChart}
        title="Actual so far, with the projected remainder stacked on top"
        frameProps={{
          data: stackedBars,
          categoryAccessor: "month",
          stackBy: "part",
          valueAccessor: "value",
          colorScheme: { Actual: BLUE, Projected: BLUE },
          height: 300,
          barPadding: 60,
          showLegend: false,
          styleRules: [
            {
              when: { field: "part", eq: "Projected" },
              style: { fillPattern: "grid", stroke: BLUE, strokeDasharray: "4 3" },
            },
          ],
        }}
        overrideProps={{ data: "stackedBars" }}
      />

      <h2 id="split-area">Splitting a series at "now"</h2>
      <p>
        A line or area is one mark per series, so a rule cannot pick out part of it the way it
        picks out one bar. An x-axis threshold names a position along the series instead. On{" "}
        <code>AreaChart</code> and <code>StackedAreaChart</code>, a rule such as{" "}
        <code>{"{ axis: \"x\", gte: now }"}</code> splits every series at that x, and each part
        takes the style the rules give it.
      </p>
      <LiveExample
        type={AreaChart}
        title="A line until now, a projection drawn as a grid after"
        startHidden={false}
        frameProps={{
          data: signups,
          xAccessor: "month",
          yAccessor: "value",
          color: BLUE,
          curve: "monotoneX",
          height: 320,
          yExtent: [0, 70],
          styleRules: [
            { when: { axis: "x", lt: NOW }, style: { fillOpacity: 0 } },
            { when: { axis: "x", gte: NOW }, style: dashedGrid },
          ],
          annotations: [{ type: "x-threshold", month: NOW, label: "Now", color: "#161616" }],
        }}
        overrideProps={{ data: "signups" }}
      />
      <p>
        The split happens after the areas are stacked, so the stack is exactly the one you would
        get without the rule. <code>backgroundOpacity</code> adds a faint tint of the series color
        under the cells, which helps a stack read as continuous bands.
      </p>
      <LiveExample
        type={StackedAreaChart}
        title="Each stacked series: solid before now, a grid after"
        startHidden={false}
        frameProps={{
          data: stackedSeries,
          xAccessor: "month",
          yAccessor: "value",
          areaBy: "region",
          colorBy: "region",
          colorScheme: { East: BLUE, West: TEAL },
          curve: "linear",
          areaOpacity: 1,
          height: 340,
          styleRules: [
            {
              when: { axis: "x", gte: NOW },
              style: { fillPattern: { backgroundOpacity: 0.08 }, strokeDasharray: "6 4" },
            },
          ],
          annotations: [{ type: "x-threshold", month: NOW, label: "Now", color: "#161616" }],
        }}
        overrideProps={{ data: "stackedSeries" }}
      />
      <p>
        On a time axis the threshold is epoch milliseconds: <code>gte: now.getTime()</code>. Only
        declarative x thresholds (<code>gt</code>, <code>gte</code>, <code>lt</code>,{" "}
        <code>lte</code>, <code>within</code>, <code>outside</code>) split a series. A predicate
        function still styles a series as a whole.
      </p>

      <h2 id="descriptor">The descriptor</h2>
      <p>
        <code>"grid"</code> is whole 3&nbsp;px squares on a 4&nbsp;px pitch. <code>"pulse"</code>{" "}
        is the same grid shaded from full strength at the bottom to faint at the top, and pulsing.
        Pass an object to change anything about either. Every field but a <code>cell</code>{" "}
        function is optional and JSON-safe, so a pattern survives a serialized config and a
        server render.
      </p>
      <CodeBlock
        language="ts"
        code={`fillPattern?: "grid" | "pulse" | "none" | FillPattern

interface FillPattern {
  cell?: "square" | "dot" | SymbolName | GlyphDef | CellRecipe  // default "square"
  pitch?: number | [number, number]  // cell size in px (default 4)
  size?: number                      // the cell mark's size in px (default 3)
  scale?: number                     // multiplies pitch and size (default 1)
  color?: string                     // default: the mark's own fill
  opacity?: number | {               // of the cells, or a shade across the mark;
    from: number                     //   fillOpacity does not dim them
    to: number
    direction?: Direction            // default "up"
  }
  background?: string                // tint color under the cells (default: the mark's fill)
  backgroundOpacity?: number         // tint opacity, 0–1 (default 0: no tint)
  density?: number | {               // share of cells kept, or a ramp across the mark
    from: number
    to: number
    direction?: Direction
    order?: "ordered" | "random"
    edge?: boolean                   // keep the whole row where the ramp ends
  }
  fit?: "whole" | "center"           // default "whole"
  anchor?: Anchor | [Anchor, Anchor] // where the lattice starts; a pair sets x and y apart
  padding?: number                   // min gap to the mark's edge
  snap?: boolean                     // whole-pixel size and pitch on canvas (default true)
  motion?: boolean | {               // the cells pulse on canvas
    period?: number                  // ms per pulse (default 1600)
    amount?: number                  // how far they fade, 0–1 (default 0.5); 0 hands the clock to a cell recipe
  }
}
type Anchor = "auto" | "mark" | "plot"
type Direction = "up" | "down" | "left" | "right" | "outward" | "inward"`}
      />
      <p>
        <code>"none"</code> switches off a pattern set by an earlier rule, following the usual
        last-rule-wins cascade. <code>scale</code> keeps the proportions of a pattern while
        changing its grain: the three bars below are the same pattern at 1×, 2×, and 4×.
      </p>
      <LiveExample
        type={BarChart}
        title="One pattern at three scales"
        frameProps={{
          data: [
            { grain: "1×", value: 60, scale: 1 },
            { grain: "2×", value: 60, scale: 2 },
            { grain: "4×", value: 60, scale: 4 },
          ],
          categoryAccessor: "grain",
          valueAccessor: "value",
          color: BLUE,
          height: 260,
          barPadding: 50,
          styleRules: [{ style: (d) => ({ fillPattern: { scale: d.scale } }) }],
        }}
      />

      <h2 id="shade-and-pulse">Shade, pulse, and edges</h2>
      <p>
        <code>opacity</code> as a ramp shades the cells across the mark, in tenths so a canvas and
        an SVG draw the same steps. <code>motion</code> makes the whole grid pulse on canvas; it
        draws the grid at rest in static SVG and server renders, under reduced motion, while the
        chart is paused and in a hidden tab. <code>"pulse"</code> is both together, and it is the
        look the <Link to="/features/data-states">pending data state</Link> draws by default.{" "}
        <code>density.edge</code> keeps the row a density ramp ends on, so a column that thins
        toward its top still shows its height, and <code>anchor: ["mark", "plot"]</code> centers
        columns of cells in each bar while every bar shares the same rows.
      </p>
      <LiveExample
        type={BarChart}
        title="A plain grid, a shaded one, the pulse preset, and a thinning column on shared rows"
        frameProps={{
          data: [
            { kind: "grid", value: 52, pattern: "grid" },
            { kind: "shade", value: 60, pattern: { opacity: { from: 1, to: 0.3, direction: "up" } } },
            { kind: "pulse", value: 56, pattern: "pulse" },
            {
              kind: "edge",
              value: 44,
              pattern: { pitch: [6, 8], size: 4, anchor: ["mark", "plot"], density: { from: 1, to: 0.2, order: "random", edge: true } },
            },
          ],
          categoryAccessor: "kind",
          valueAccessor: "value",
          color: BLUE,
          height: 260,
          barPadding: 40,
          styleRules: [{ style: (d) => ({ fillPattern: d.pattern }) }],
        }}
      />
      <p>
        A <code>cell</code> function draws each cell however you like, and with <code>motion</code>{" "}
        set it receives the chart&apos;s clock as <code>time</code>. Set{" "}
        <code>{"motion: { amount: 0 }"}</code> to switch off the built-in pulse and animate the cells
        yourself. Keep the function and the pattern object stable between renders (a module
        constant or a memo), since a new function starts a new layout.
      </p>
      <CodeBlock
        language="jsx"
        code={`// A wave that sweeps across the cells, left to right, every two seconds.
const sweep = {
  motion: { amount: 0 },
  cell: ({ u, time }) => ({ opacity: 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (u - time / 2000))) }),
}
<BarChart data={data} styleRules={[{ style: { fillPattern: sweep } }]} ... />`}
      />

      <h2 id="tint">A tint under the cells</h2>
      <p>
        <code>backgroundOpacity</code> fills the mark under its cells with the mark's own color,
        so the whole shape reads as a light version of its series and the cells sit on top.{" "}
        <code>{"{ backgroundOpacity: 0.25 }"}</code> is a quarter-strength fill. The tint is the
        mark's <code>fill</code>, which is also the cells' color, so every series is tinted with its
        own. When <code>color</code> recolors the cells, the tint keeps the mark's color; set{" "}
        <code>background</code> to tint with a different one.
      </p>
      <LiveExample
        type={BarChart}
        title="Cells alone, over a 25% tint, and recolored over the same tint"
        startHidden={false}
        frameProps={{
          data: [
            { look: "Cells", value: 60, pattern: { scale: 2 } },
            { look: "Cells + 25% tint", value: 60, pattern: { scale: 2, backgroundOpacity: 0.25 } },
            {
              look: "Recolored cells + tint",
              value: 60,
              pattern: { scale: 2, color: MAGENTA, backgroundOpacity: 0.25 },
            },
          ],
          categoryAccessor: "look",
          valueAccessor: "value",
          color: BLUE,
          height: 260,
          barPadding: 50,
          styleRules: [{ style: (d) => ({ fillPattern: d.pattern }) }],
        }}
      />
      <LiveExample
        type={DonutChart}
        title="Each slice tinted with its own color"
        frameProps={{
          data: forecastSlices,
          categoryAccessor: "category",
          valueAccessor: "value",
          colorScheme: { Booked: BLUE, Committed: TEAL, Forecast: MAGENTA },
          height: 320,
          styleRules: [{ style: { fillPattern: { pitch: 6, size: 4, backgroundOpacity: 0.25 } } }],
        }}
        overrideProps={{ data: "forecastSlices" }}
      />

      <h2 id="density">Coverage that thins</h2>
      <p>
        <code>density</code> keeps a share of the cells. Give it a ramp and coverage thins across
        the mark: here it starts full at "now" and falls to a fifth by the end of the projection,
        so the further out the estimate, the less ink it gets. <code>"ordered"</code> thinning
        drops cells in an even, repeatable order; <code>"random"</code> scatters them. Either way
        the result is the same on every render and in every environment.
      </p>
      <LiveExample
        type={AreaChart}
        title="A projection that fades with distance"
        startHidden={false}
        frameProps={{
          data: signups,
          xAccessor: "month",
          yAccessor: "value",
          color: BLUE,
          curve: "monotoneX",
          height: 320,
          yExtent: [0, 70],
          styleRules: [
            { when: { axis: "x", lt: NOW }, style: { fillOpacity: 0 } },
            {
              when: { axis: "x", gte: NOW },
              style: {
                fillPattern: { density: { from: 1, to: 0.2, direction: "right" } },
                strokeDasharray: "6 4",
              },
            },
          ],
          annotations: [{ type: "x-threshold", month: NOW, label: "Now", color: "#161616" }],
        }}
        overrideProps={{ data: "signups" }}
      />

      <h2 id="shapes">Every shape</h2>
      <p>
        The lattice is laid into the mark's real outline, so wedges, circles, and irregular regions
        hold whole cells the same way a bar does. On a wedge the lattice is centered on the pie, so
        neighboring wedges line up.
      </p>
      <LiveExample
        type={DonutChart}
        title="A forecast slice"
        startHidden={false}
        frameProps={{
          data: forecastSlices,
          categoryAccessor: "category",
          valueAccessor: "value",
          colorScheme: { Booked: BLUE, Committed: TEAL, Forecast: BLUE },
          height: 320,
          styleRules: [
            {
              when: { field: "category", eq: "Forecast" },
              style: { fillPattern: "grid", stroke: BLUE, strokeDasharray: "4 3" },
            },
          ],
        }}
        overrideProps={{ data: "forecastSlices" }}
      />
      <LiveExample
        type={ForceDirectedGraph}
        title="Planned services in a dependency graph"
        frameProps={{
          nodes: serviceNodes,
          edges: serviceEdges,
          nodeIDAccessor: "id",
          nodeSize: "weight",
          nodeSizeRange: [14, 26],
          colorBy: "state",
          colorScheme: { live: BLUE, planned: BLUE },
          showLabels: true,
          nodeLabel: "id",
          height: 360,
          styleRules: [
            {
              when: { field: "state", eq: "planned" },
              style: { fillPattern: "grid", stroke: BLUE, strokeDasharray: "3 3" },
            },
          ],
        }}
        overrideProps={{ nodes: "serviceNodes", edges: "serviceEdges" }}
      />
      <p>
        Map regions use one lattice for the whole map, so the cells in neighboring countries sit on
        the same grid.
      </p>
      <PendingRegionsMap />
      <CodeBlock
        language="jsx"
        code={`<ChoroplethMap
  areas={areas}
  valueAccessor="value"
  colorScheme="blues"
  styleRules={[
    { when: (d) => d.properties.pending, style: { fillPattern: { pitch: 4, size: 2 } } },
  ]}
/>`}
      />

      <h2 id="cells">What a cell holds</h2>
      <p>
        <code>cell</code> can be any named symbol or a <Link to="/custom-charts/glyph-marks">glyph</Link>{" "}
        definition, which fills a bar with whole pictograms. <code>size</code> is the mark's overall
        size, so every shape fits the same cell. This is a texture, not a count: the number of
        pictograms follows the bar's pixel size. For one sign per unit of data, use the{" "}
        <code>unitize</code> recipe or <code>layoutCellGrid</code> below.
      </p>
      <LiveExample
        type={BarChart}
        title="Pictogram cells"
        startHidden={false}
        frameProps={{
          data: headcount,
          categoryAccessor: "team",
          valueAccessor: "people",
          color: TEAL,
          height: 320,
          barPadding: 60,
          styleRules: [{ style: { fillPattern: { cell: PERSON, pitch: [12, 24], size: 20 } } }],
        }}
        overrideProps={{ data: "headcount" }}
      />
      <p>
        For anything the descriptor does not cover, <code>cell</code> can be a function. It is
        called for each cell with its position, the mark's datum, and a stable random number, and
        returns that cell's color, size, shape, or nothing to leave it empty. Here each bar mixes
        two colors in proportion to a field. A function is React-only; it cannot cross a JSON
        boundary.
      </p>
      <LiveExample
        type={BarChart}
        title="Mixing colors by share"
        frameProps={{
          data: tickets,
          categoryAccessor: "queue",
          valueAccessor: "total",
          height: 300,
          barPadding: 60,
          styleRules: [
            {
              style: {
                fillPattern: {
                  pitch: 7,
                  size: 5,
                  cell: ({ datum, random }) => ({
                    color: random < datum.resolved ? "#2a9d8f" : "#c9ced6",
                  }),
                },
              },
            },
          ],
        }}
        overrideProps={{ data: "tickets" }}
      />

      <h2 id="cell-grid">The layout on its own</h2>
      <p>
        <code>layoutCellGrid</code> from <code>semiotic/recipes</code> is the same whole-cell layout
        as a pure function. Use it in a{" "}
        <Link to="/custom-charts/custom-layouts">custom layout</Link> when you want each cell as a
        real scene node that can be hovered, labeled, or colored by data, or to arrange unit signs
        inside an arbitrary shape.
      </p>
      <CellGridDemo />
      <CodeBlock
        language="js"
        code={`import { layoutCellGrid, fillRegionFromPath } from "semiotic/recipes"

const { cells, size } = layoutCellGrid(fillRegionFromPath(outlinePath), {
  pitch: [12, 22],
  size: 18,
  shape: personGlyph,
})

// In a custom layout, one glyph node per cell:
const nodes = cells.map((cell, i) => ({
  type: "glyph",
  x: cell.x,
  y: cell.y,
  size,
  glyph: personGlyph,
  style: { fill: i < supporters ? "#3366ff" : "#c9ced6" },
  datum: null,
}))`}
      />
      <p>
        A region is a rect, a circle, or a polygon with any number of rings.{" "}
        <code>fillRegionFromPath</code> builds one from an SVG path and{" "}
        <code>fillRegionFromSector</code> from a pie or donut wedge.
      </p>

      <h2 id="rendering">How it is drawn</h2>
      <table className="reference-table">
        <thead>
          <tr>
            <th>Concern</th>
            <th>Behavior</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Edges</td>
            <td>
              <code>fit: "whole"</code> draws a cell only when its mark lies fully inside the shape,
              clear of the outline by half the stroke width. <code>fit: "center"</code> draws it when
              the cell's center is inside.
            </td>
          </tr>
          <tr>
            <td>Lattice origin</td>
            <td>
              <code>anchor: "auto"</code> centers the lattice on bars, circles, symbols, and wedges,
              and uses one plot-wide lattice for areas and map regions, so stacked layers line up and
              a moving edge reveals fixed cells. Force either with <code>"mark"</code> or{" "}
              <code>"plot"</code>; <code>"plot"</code> suits streaming bars.
            </td>
          </tr>
          <tr>
            <td>Canvas</td>
            <td>
              The mark size and the pitch round to whole device pixels, so every cell is crisp and
              every gap is equal: a 2.5&nbsp;px mark on a 3.5&nbsp;px pitch draws a 3&nbsp;px mark
              every 4&nbsp;px at 1× and a 5&nbsp;px mark every 7&nbsp;px at 2×. The drawn pitch can
              differ from the one you asked for by up to half a device pixel. Set <code>snap: false</code> for the exact,
              antialiased geometry.
            </td>
          </tr>
          <tr>
            <td>Server SVG</td>
            <td>
              The same layout at the exact pitch and size, since SVG has no pixel grid to snap to. A
              uniform pattern is one dashed <code>{"<path>"}</code> per row however many cells it holds.
            </td>
          </tr>
          <tr>
            <td>Opacity</td>
            <td>
              The mark's <code>opacity</code> (and selection dimming) applies to the cells.{" "}
              <code>fillOpacity</code> does not: use the pattern's own <code>opacity</code>.
            </td>
          </tr>
          <tr>
            <td>No interior</td>
            <td>
              Lines, candlesticks, heat-map cells, and glyph marks have nothing to tile. They keep
              their normal paint.
            </td>
          </tr>
          <tr>
            <td>Loading</td>
            <td>
              The pattern engine is a separate chunk that loads the first time a chart asks for a
              pattern, so charts that never use one do not pay for it. Until it arrives, patterned
              marks are drawn as outlines (never as a solid stand-in), and the chart repaints when
              it lands. Call <code>await preloadFillPatterns()</code> to have cells on the very
              first paint, or before server-rendering client chart components.{" "}
              <code>renderChart</code> from <code>semiotic/server</code> always has it.
            </td>
          </tr>
          <tr>
            <td>Small marks</td>
            <td>
              A mark too small to hold a single cell keeps its solid fill, so it never turns
              hollow.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        A pattern is a second channel beside color, which helps when color alone carries meaning.
        The legend still shows the series color, so say in the chart's <code>description</code> what
        the pattern stands for.
      </p>

      <h2 id="related">Related</h2>
      <ul>
        <li>
          <Link to="/features/style-rules">Style Rules & Labels</Link>: the rule cascade, thresholds,
          and hatch fills.
        </li>
        <li>
          <Link to="/custom-charts/glyph-marks">Glyph Marks</Link>: pictogram definitions and the{" "}
          <code>unitize</code> recipe.
        </li>
        <li>
          <Link to="/annotations/overview">Annotations</Link>: threshold lines and labels such as
          the "Now" marker above.
        </li>
      </ul>
    </PageLayout>
  )
}
