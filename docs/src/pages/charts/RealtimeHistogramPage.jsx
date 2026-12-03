import React, { useRef, useEffect, useState, useMemo } from "react"
import { RealtimeHistogram, LineChart, AreaChart, LinkedCharts, useFilteredData } from "semiotic"

import TemporalHistogramLinkedExample from "../../examples/TemporalHistogramLinkedExample"
import TemporalHistogramHoverExample, { temporalHistogramHoverCode } from "../../examples/TemporalHistogramHoverExample"
import TemporalHistogramMultiTooltipExample, { temporalHistogramMultiTooltipCode } from "../../examples/TemporalHistogramMultiTooltipExample"
import TemporalHistogramValueBandsExample, { temporalHistogramValueBandsCode } from "../../examples/TemporalHistogramValueBandsExample"
import TemporalHistogramZonesExample, { temporalHistogramZonesCode } from "../../examples/TemporalHistogramZonesExample"
import TemporalHistogramBoundariesExample, { temporalHistogramBoundariesCode } from "../../examples/TemporalHistogramBoundariesExample"

import ComponentMeta from "../../components/ComponentMeta"
import PropTable from "../../components/PropTable"
import CodeBlock from "../../components/CodeBlock"
import PageLayout from "../../components/PageLayout"
import { Link } from "react-router-dom"

// Responsive container hook

function useContainerWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setWidth(entry.contentRect.width)
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return [ref, width]
}

// Live streaming demos

function BasicBarDemo() {
  const chartRef = useRef()
  const indexRef = useRef(0)
  const [containerRef, containerWidth] = useContainerWidth()

  useEffect(() => {
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        chartRef.current.push({
          time: i,
          value: Math.floor(Math.random() * 39) + 1,
        })
      }
    }, 30)
    return () => clearInterval(id)
  }, [])

  return (
    <div ref={containerRef} style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
      {containerWidth && (
        <RealtimeHistogram
          ref={chartRef}
          size={[containerWidth, 280]}
          binSize={20}
          fill="#007bff"
          windowSize={200}
          showAxes={true}
        />
      )}
    </div>
  )
}

const HISTOGRAM_CATEGORIES = ["errors", "warnings", "info"]

function StackedBarDemo() {
  const chartRef = useRef()
  const indexRef = useRef(0)
  const [containerRef, containerWidth] = useContainerWidth()
  useEffect(() => {
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        const cat = HISTOGRAM_CATEGORIES[i % HISTOGRAM_CATEGORIES.length]
        const ranges = { errors: 5, warnings: 10, info: 20 }
        chartRef.current.push({
          time: Math.floor(i / 3),
          value: Math.floor(Math.random() * ranges[cat]) + 1,
          category: cat,
        })
      }
    }, 30)
    return () => clearInterval(id)
  }, [])

  return (
    <div ref={containerRef} style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
      {containerWidth && (
        <RealtimeHistogram
          ref={chartRef}
          size={[containerWidth, 280]}
          binSize={20}
          categoryAccessor="category"
          colors={{ errors: "#dc3545", warnings: "#fd7e14", info: "#007bff" }}
          windowSize={200}
          showAxes={true}
        />
      )}
    </div>
  )
}

function StyledBarDemo() {
  const chartRef = useRef()
  const indexRef = useRef(0)
  const [containerRef, containerWidth] = useContainerWidth()

  useEffect(() => {
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        chartRef.current.push({
          time: i,
          value: Math.floor(Math.abs(Math.sin(i * 0.04)) * 50) + 5,
        })
      }
    }, 30)
    return () => clearInterval(id)
  }, [])

  return (
    <div ref={containerRef} style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
      {containerWidth && (
        <RealtimeHistogram
          ref={chartRef}
          size={[containerWidth, 280]}
          binSize={20}
          fill="#28a745"
          stroke="#1e7e34"
          gap={2}
          windowSize={200}
          showAxes={true}
        />
      )}
    </div>
  )
}

// Brush demos

function StaticDataDemo() {
  const [containerRef, containerWidth] = useContainerWidth()
  const [brushExtent, setBrushExtent] = useState(null)
  const [mode, setMode] = useState("static")
  const chartRef = useRef()
  const indexRef = useRef(0)

  const staticData = useMemo(() => {
    const points = []
    for (let i = 0; i < 100; i++) {
      points.push({ time: i, value: Math.floor(Math.random() * 40) + 1 })
    }
    return points
  }, [])

  useEffect(() => {
    if (mode !== "streaming") return
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        chartRef.current.push({ time: i, value: Math.floor(Math.random() * 39) + 1 })
      }
    }, 30)
    return () => clearInterval(id)
  }, [mode])

  return (
    <div>
      <div style={{ marginBottom: 8 }}>
        <button
          onClick={() => setMode(mode === "static" ? "streaming" : "static")}
          style={{ padding: "4px 12px", borderRadius: 4, border: "1px solid var(--surface-3)", background: "var(--surface-2)", cursor: "pointer" }}
        >
          Switch to {mode === "static" ? "streaming" : "static"} mode
        </button>
      </div>
      <div ref={containerRef} style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
        {containerWidth && mode === "static" && (
          <RealtimeHistogram
            data={staticData}
            size={[containerWidth, 280]}
            binSize={10}
            fill="#007bff"
            showAxes={true}
            brush="x"
            onBrush={(extent) => setBrushExtent(extent)}
          />
        )}
        {containerWidth && mode === "streaming" && (
          <RealtimeHistogram
            ref={chartRef}
            size={[containerWidth, 280]}
            binSize={20}
            fill="#007bff"
            windowSize={200}
            showAxes={true}
            brush="x"
            onBrush={(extent) => setBrushExtent(extent)}
          />
        )}
      </div>
      {brushExtent && (
        <div style={{ marginTop: 8, padding: "8px 12px", background: "var(--surface-2)", borderRadius: 4, fontFamily: "monospace", fontSize: 13 }}>
          Selected time range: [{brushExtent.x[0].toFixed(1)}, {brushExtent.x[1].toFixed(1)}]
        </div>
      )}
    </div>
  )
}

function StreamingBrushDemo() {
  const chartRef = useRef()
  const indexRef = useRef(0)
  const [containerRef, containerWidth] = useContainerWidth()
  const [brushExtent, setBrushExtent] = useState(null)

  useEffect(() => {
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        chartRef.current.push({ time: i, value: Math.floor(Math.random() * 39) + 1 })
      }
    }, 50)
    return () => clearInterval(id)
  }, [])

  const binCount = brushExtent
    ? Math.round((brushExtent.x[1] - brushExtent.x[0]) / 20)
    : 0

  return (
    <div>
      <div ref={containerRef} style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
        {containerWidth && (
          <RealtimeHistogram
            ref={chartRef}
            size={[containerWidth, 280]}
            binSize={20}
            fill="#6f42c1"
            windowSize={200}
            showAxes={true}
            brush={{ dimension: "x", snap: "bin" }}
            onBrush={(extent) => setBrushExtent(extent)}
          />
        )}
      </div>
      <div style={{ marginTop: 8, padding: "8px 12px", background: "var(--surface-2)", borderRadius: 4, fontFamily: "monospace", fontSize: 13 }}>
        {brushExtent
          ? `Brush: [${brushExtent.x[0].toFixed(0)}, ${brushExtent.x[1].toFixed(0)}] (${binCount} bins)`
          : "Drag on the chart to brush. The selection tracks and shrinks as data scrolls."}
      </div>
    </div>
  )
}

/**
 * Inner component that consumes the "timeRange" selection via useFilteredData.
 * Must be rendered inside <LinkedCharts> so the SelectionProvider is available.
 */
function FilteredLineOverlay({ allData, chartWidth }) {
  const filteredData = useFilteredData(allData, "timeRange")
  const hasBrush = filteredData.length < allData.length

  const timeExtent = allData.length > 1
    ? [allData[0].time, allData[allData.length - 1].time]
    : undefined
  const valueExtent = [0, 50]

  return (
    <div style={{ position: "relative", "--semiotic-border": "rgba(204,204,204,0.25)", "--semiotic-grid": "rgba(224,224,224,0.25)" }}>
      {/* Base layer: the full time series, always visible and always
          faded. Stable styling across brush on/off so the visual
          doesn't jump — the brush just adds the overlay on top. */}
      <LineChart
        data={allData}
        xAccessor="time"
        yAccessor="value"
        width={chartWidth}
        height={200}
        color="#c4cdd8"
        lineWidth={1}
        frameProps={{
          xExtent: timeExtent,
          yExtent: valueExtent,
          showAxes: true,
        }}
      />
      {/* Overlay: filtered subset as a bold blue line with gradient fill.
          Absolutely positioned so it lines up pixel-for-pixel with the
          base chart (same xExtent/yExtent → same data-to-pixel mapping).
          `pointerEvents: none` keeps tooltip/brush interaction on the base. */}
      {hasBrush && filteredData.length > 1 && (
        <div style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          <AreaChart
            data={filteredData}
            xAccessor="time"
            yAccessor="value"
            width={chartWidth}
            height={200}
            color="#007bff"
            areaOpacity={0.35}
            gradientFill={{ stops: [
              { offset: 0, opacity: 0.8 },
              { offset: 1, opacity: 0.05 },
            ] }}
            showLine
            lineWidth={2}
            frameProps={{
              xExtent: timeExtent,
              yExtent: valueExtent,
              showAxes: false,
              background: "transparent",
            }}
          />
        </div>
      )}
    </div>
  )
}

function LinkedBrushDemo() {
  const histRef = useRef()
  const indexRef = useRef(0)
  const [containerRef, containerWidth] = useContainerWidth()
  const [allData, setAllData] = useState([])

  useEffect(() => {
    const id = setInterval(() => {
      const i = indexRef.current++
      const val = Math.floor(Math.random() * 39) + 1
      const point = { time: i, value: val }

      // Push to streaming histogram
      if (histRef.current) {
        histRef.current.push(point)
      }

      // Accumulate for the static line/area overlay (keep last 200)
      setAllData((prev) => {
        const next = [...prev, point]
        return next.length > 200 ? next.slice(next.length - 200) : next
      })
    }, 50)
    return () => clearInterval(id)
  }, [])

  const chartWidth = containerWidth ? containerWidth - 32 : 500

  return (
    <div ref={containerRef}>
      <LinkedCharts>
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 16 }}>
          <div style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "var(--text-secondary)" }}>Histogram (brush to filter)</div>
            {containerWidth && (
              <RealtimeHistogram
                ref={histRef}
                size={[chartWidth, 200]}
                binSize={20}
                fill="#007bff"
                windowSize={200}
                showAxes={true}
                brush={{ dimension: "x", snap: "bin" }}
                linkedBrush="timeRange"
              />
            )}
          </div>
          <div style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "var(--text-secondary)" }}>Line Chart (filtered by brush)</div>
            {containerWidth && allData.length > 1 && (
              <FilteredLineOverlay allData={allData} chartWidth={chartWidth} />
            )}
          </div>
        </div>
      </LinkedCharts>
    </div>
  )
}

// Stacked brush → multi-line demo

const CATEGORIES = ["errors", "warnings", "info"]
const CATEGORY_COLORS = { errors: "#dc3545", warnings: "#fd7e14", info: "#007bff" }

const CATEGORY_SCHEME = [CATEGORY_COLORS.errors, CATEGORY_COLORS.warnings, CATEGORY_COLORS.info]
const CATEGORY_SCHEME_FADED = [
  "rgba(220, 53, 69, 0.25)",
  "rgba(253, 126, 20, 0.25)",
  "rgba(0, 123, 255, 0.25)",
]

/**
 * Consumes the "catBrush" selection and renders:
 * - Faded thin lines per category (unfiltered, always visible) with legend
 * - Bold thick lines per category (filtered subset, overlay, no legend)
 * The base owns the legend so it stays stable across brush on/off; the
 * overlay is pure visual emphasis with `showLegend={false}`.
 */
function FilteredMultiLineOverlay({ allData, chartWidth }) {
  const filteredData = useFilteredData(allData, "catBrush")
  const hasBrush = filteredData.length < allData.length

  const timeExtent = allData.length > 1
    ? [allData[0].time, allData[allData.length - 1].time]
    : undefined
  const valueExtent = [0, 25]

  // Shared margin so overlaid charts align (110 right for legend)
  const sharedMargin = { top: 10, right: 110, bottom: 40, left: 50 }

  return (
    <div style={{ position: "relative", "--semiotic-border": "rgba(204,204,204,0.25)", "--semiotic-grid": "rgba(224,224,224,0.25)" }}>
      {/* Base layer: full time series per category, always rendered with
          faded category colors. Stable styling across brush on/off so the
          visual doesn't jump — the brush just adds the bold overlay on top. */}
      <LineChart
        data={allData}
        xAccessor="time"
        yAccessor="value"
        lineBy="category"
        colorBy="category"
        colorScheme={CATEGORY_SCHEME_FADED}
        lineWidth={1}
        width={chartWidth}
        height={220}
        margin={sharedMargin}
        showLegend
        showGrid
        frameProps={{
          xExtent: timeExtent,
          yExtent: valueExtent,
          showAxes: true,
        }}
      />
      {/* Overlay: bold lines per category for the filtered subset.
          `pointerEvents: none` keeps hover/brush on the base chart.
          `background: "transparent"` in frameProps prevents the overlay
          canvas from painting a solid theme background that would hide
          the base layer. */}
      {hasBrush && filteredData.length > 1 && (
        <div style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          <LineChart
            data={filteredData}
            xAccessor="time"
            yAccessor="value"
            lineBy="category"
            colorBy="category"
            colorScheme={CATEGORY_SCHEME}
            lineWidth={3}
            width={chartWidth}
            height={220}
            margin={sharedMargin}
            showLegend={false}
            frameProps={{
              xExtent: timeExtent,
              yExtent: valueExtent,
              showAxes: false,
              background: "transparent",
            }}
          />
        </div>
      )}
    </div>
  )
}

function StackedBrushDemo() {
  const histRef = useRef()
  const indexRef = useRef(0)
  const [containerRef, containerWidth] = useContainerWidth()
  const [allData, setAllData] = useState([])

  useEffect(() => {
    const id = setInterval(() => {
      if (histRef.current) {
        const i = indexRef.current++
        // Emit one point per category per tick so lines stay in sync
        const batch = CATEGORIES.map((cat) => {
          const ranges = { errors: 5, warnings: 12, info: 22 }
          return { time: i, value: Math.floor(Math.random() * ranges[cat]) + 1, category: cat }
        })
        histRef.current.pushMany(batch)

        setAllData((prev) => {
          const next = [...prev, ...batch]
          // Keep last ~200 ticks worth (200 * 3 categories = 600 points)
          return next.length > 600 ? next.slice(next.length - 600) : next
        })
      }
    }, 60)
    return () => clearInterval(id)
  }, [])

  const chartWidth = containerWidth ? containerWidth - 32 : 500

  return (
    <div ref={containerRef}>
      <LinkedCharts>
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 16 }}>
          <div style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "var(--text-secondary)" }}>Stacked Histogram (brush to filter)</div>
            {containerWidth && (
              <RealtimeHistogram
                ref={histRef}
                size={[chartWidth, 200]}
                binSize={20}
                categoryAccessor="category"
                colors={CATEGORY_COLORS}
                windowSize={200}
                showAxes={true}
                brush={{ dimension: "x", snap: "bin" }}
                linkedBrush="catBrush"
              />
            )}
          </div>
          <div style={{ background: "var(--surface-1)", borderRadius: 8, padding: 16, border: "1px solid var(--surface-3)", overflow: "hidden" }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "var(--text-secondary)" }}>Per-Category Lines (filtered by brush)</div>
            {containerWidth && allData.length > 1 && (
              <FilteredMultiLineOverlay allData={allData} chartWidth={chartWidth} />
            )}
          </div>
        </div>
      </LinkedCharts>
    </div>
  )
}

// Props definition for PropTable

const RealtimeHistogramProps = [
  { name: "binAlign", type: '"start" | "center"', default: '"start"', description: "Centered bins surround zero-anchored grid timestamps by binSize/2 on each side. Automatic extents include whole edge bins; explicit timeExtent clips them." },
  { name: "binBoundaries", type: "number[]", required: false, default: null, description: "Bin edges, for bins of uneven width. Each bin runs from one edge to the next and includes its start; the last also includes its end. Rows outside the edges are left out, and the time axis spans them unless timeExtent is set. Replaces binSize, the zones' own sizes, and binAlign." },
  { name: "binSize", type: "number | number[]", required: false, default: null, description: "Time interval for binning data points into bars; required unless binBoundaries is set. An array is a ladder: the chart uses the smallest interval whose bars are at least minBarWidth px wide, per zone." },
  { name: "minBarWidth", type: "number", required: false, default: "20", description: "With a ladder binSize, the narrowest a bin may be drawn, in px." },
  { name: "xZones", type: "XZone[]", required: false, default: null, description: "Consecutive zones of the time axis that share the plot width by weight instead of span: { to?, label?, weight?, minShare?, focus?, binSize?, separator?, showLabel? }. Each bin reports its zone for styleRules; laid-out zones are on getScales().xZones." },
  { name: "barWidth", type: "number | { ratio?, min?, max? }", required: false, default: null, description: "Draw bars narrower than their bins: a share of the bin, with optional px limits. The whole bin column stays the hover target." },
  { name: "roundedTop", type: "number", required: false, default: null, description: "Corner radius for the end of each bar away from the baseline, on canvas and in SVG." },
  { name: "animate", type: "boolean | object", required: false, default: null, description: "Animate bars on first render and on data change; intro: { kind?, stagger?, order?, duration?, delay?, replayKey? } chooses how they enter." },
  { name: "frameProps", type: "object", required: false, default: null, description: "Other StreamXYFrame props (foregroundGraphics, interactiveGraphics, xScaleType). Props the histogram sets itself are ignored." },
  { name: "data", type: "array", required: false, default: "[]", description: "Controlled data array. Each object should contain fields matched by timeAccessor and valueAccessor." },
  { name: "timeAccessor", type: "string | function", required: false, default: '"time"', description: "Field name or function to access the time value from each data point." },
  { name: "valueAccessor", type: "string | function", required: false, default: '"value"', description: "Field name or function to access the numeric value from each data point." },
  { name: "aggregation", type: '"sum" | "count" | "mean"', required: false, default: '"sum"', description: "What each bin totals. \"count\" counts events with a valid time and ignores valueAccessor, so click or log streams without a numeric field still bin." },
  { name: "size", type: "[number, number]", required: false, default: "[500, 300]", description: "Chart dimensions as [width, height]." },
  { name: "margin", type: "object", required: false, default: null, description: "Chart margins: { top, right, bottom, left }." },
  { name: "arrowOfTime", type: '"left" | "right"', required: false, default: '"right"', description: "Direction that time flows across the chart." },
  { name: "windowMode", type: '"sliding" | "growing"', required: false, default: '"sliding"', description: 'Data retention strategy. "sliding" discards old points beyond windowSize.' },
  { name: "windowSize", type: "number", required: false, default: "200", description: "Ring buffer capacity when using sliding window mode." },
  { name: "timeExtent", type: "[number, number]", required: false, default: null, description: "Fixed time domain. Defaults to auto-fit." },
  { name: "valueExtent", type: "[number, number]", required: false, default: null, description: "Fixed value domain. Defaults to auto-fit." },
  { name: "extentPadding", type: "number", required: false, default: null, description: "Padding factor applied to auto-computed extents." },
  { name: "categoryAccessor", type: "string | function", required: false, default: null, description: "Category accessor for stacked bars. When provided, bars are stacked by category within each bin." },
  { name: "colors", type: "object", required: false, default: null, description: "Category-to-color map for stacked bars. Keys also determine stack order." },
  { name: "fill", type: "string", required: false, default: null, description: "Bar fill color, or fallback for categories missing from colors." },
  { name: "stroke", type: "string", required: false, default: null, description: "Bar stroke (outline) color." },
  { name: "strokeWidth", type: "number", required: false, default: null, description: "Bar stroke width." },
  { name: "cursor", type: "CSS cursor", required: false, default: null, description: 'Presentation-only cursor for bars, such as "pointer". It does not add click or keyboard behavior and is also inherited by TemporalHistogram.' },
  { name: "gap", type: "number", required: false, default: null, description: "Gap between bars in pixels." },
  { name: "valueBands", type: "Array<{ upTo?: number; fill: string | HatchFill }>", required: false, default: null, description: "Split each unstacked bar's fill at value edges. A last band without upTo covers every higher value; values no band covers keep the bar fill. Stacked bins ignore it." },
  { name: "responsiveWidth", type: "boolean", description: "Fit the container width before paint and on resize." },
  { name: "responsiveHeight", type: "boolean", description: "Fit a parent with a definite height." },
  { name: "showTimeAxis", type: "boolean", default: "true", description: "Hide the time axis with false; removes its default margin." },
  { name: "showValueAxis", type: "boolean", default: "true", description: "Hide the value axis with false; removes its default margin." },
  { name: "axes", type: "array", description: "Shared XY axes configuration. Its entries override the visibility conveniences; an orientation it leaves out still follows showTimeAxis / showValueAxis." },
  { name: "direction", type: '"up" | "down"', default: '"up"', description: "Reverse the value domain for mirrored histograms, including push mode." },
  { name: "linkedHover", type: "boolean | string | object", description: "Publish a named hover selection using bin fields or authored source-row fields." },
  { name: "selection", type: "object", description: "Consume a named selection and dim unmatched bins." },
  { name: "showAxes", type: "boolean", required: false, default: "true", description: "Show axis baselines, ticks, and labels." },
  { name: "showGrid", type: "boolean", default: "false", description: "Show grid lines. Set grid: false on the bottom axis for horizontal lines only." },
  { name: "hoverHighlight", type: "boolean", default: "false", description: "Dim other time bins on hover, keeping the whole stacked column highlighted. Also supported by TemporalHistogram; no category accessor is required." },
  { name: "background", type: "string", required: false, default: null, description: "Background fill color for the chart area." },
  { name: "enableHover", type: "boolean | object", required: false, default: null, description: "Enable hover annotations on bars." },
  { name: "tooltip", type: 'boolean | "multi" | object | function', required: false, default: null, description: 'Tooltip config. "multi" or { mode: "multi", content? } lists every stacked category in the hovered bin.' },
  { name: "tooltipContent", type: "function", required: false, default: null, description: "Custom tooltip render function. Receives hover data." },
  { name: "onHover", type: "function", required: false, default: null, description: "Callback fired on hover. Receives hover data or null." },
  { name: "annotations", type: "array", required: false, default: null, description: "Array of annotation objects rendered on the chart." },
  { name: "svgAnnotationRules", type: "function", required: false, default: null, description: "Custom SVG annotation render function." },
  { name: "tickFormatTime", type: "function", required: false, default: null, description: "Custom formatter for time axis tick labels; the default tooltip formats its bin range with it too (epoch-millisecond bins otherwise show a UTC date and time)." },
  { name: "tickFormatValue", type: "function", required: false, default: null, description: "Custom formatter for value axis tick labels." },
  { name: "className", type: "string", required: false, default: null, description: "CSS class name for the chart container." },
  { name: "brush", type: 'boolean | "x" | object', required: false, default: null, description: 'Brush configuration. `true` defaults to `{ dimension: "x", snap: "bin" }`. Object form accepts `dimension` ("x"|"y"|"xy") and `snap` ("continuous"|"bin").' },
  { name: "onBrush", type: "function", required: false, default: null, description: "Callback when brush selection changes. Receives `{ x: [min, max], y: [min, max] }` or `null` when cleared." },
  { name: "linkedBrush", type: "string | object", required: false, default: null, description: "Linked brush for cross-chart coordination via LinkedCharts. String shorthand sets the selection name." },
]

// Component

export default function RealtimeHistogramPage() {
  return (
    <PageLayout
      title="RealtimeHistogram"
      tier="charts"
      breadcrumbs={[
        { label: "Charts", path: "/charts" },
        { label: "Realtime", path: "/charts" },
        { label: "RealtimeHistogram", path: "/charts/realtime-histogram" },
      ]}
      prevPage={{ title: "Realtime Line Chart", path: "/charts/realtime-line-chart" }}
      nextPage={{ title: "Realtime Swarm Chart", path: "/charts/realtime-swarm-chart" }}
    >
      <ComponentMeta
        componentName="RealtimeHistogram"
        importStatement='import { RealtimeHistogram } from "semiotic"'
        tier="charts"
        wraps="StreamXYFrame"
        wrapsPath="/frames/realtime-frame"
        related={[
          { name: "RealtimeLineChart", path: "/charts/realtime-line-chart" },
          { name: "RealtimeSwarmChart", path: "/charts/realtime-swarm-chart" },
          { name: "RealtimeWaterfallChart", path: "/charts/realtime-waterfall-chart" },
          { name: "StreamXYFrame", path: "/frames/realtime-frame" },
        ]}
      />

      <p>
        RealtimeHistogram renders a streaming temporal histogram. Incoming data
        points are binned by time interval and rendered as bars that scroll
        across the chart. It wraps{" "}
        <Link to="/frames/realtime-frame">StreamXYFrame</Link> with{" "}
        <code>chartType="bar"</code> and supports both simple and stacked
        (categorical) modes. Edge bins that only partially fall within the
        visible time window are rendered at proportionally narrower widths.
      </p>

      <h2 id="quick-start">Quick Start</h2>

      <p>
        Create a ref, push data points on an interval, and
        RealtimeHistogram bins and renders them as bars. The{" "}
        <code>binSize</code> prop defines the time interval for aggregation.
      </p>

      <p>
        Set <code>binAlign="center"</code> when each sample timestamp identifies
        the center of its time slot. Bins follow a zero-anchored grid and cover
        <code>{"[timestamp - binSize/2, timestamp + binSize/2)"}</code>. Automatic
        extents include the full first and last bins; explicit <code>timeExtent</code>
        still clips at the requested bounds. Stacking and brush snapping use the
        same boundaries.
      </p>

      <BasicBarDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`import { RealtimeHistogram } from "semiotic"
import { useRef, useEffect } from "react"

function StreamingBars() {
  const chartRef = useRef()
  const indexRef = useRef(0)

  useEffect(() => {
    const id = setInterval(() => {
      chartRef.current?.push({
        time: indexRef.current++,
        value: Math.floor(Math.random() * 39) + 1
      })
    }, 30)
    return () => clearInterval(id)
  }, [])

  return (
    <RealtimeHistogram
      ref={chartRef}
      binSize={20}
      fill="#007bff"
      windowSize={200}
      showAxes={true}
    />
  )
}`}
          language="jsx"
        />
      </div>

      <h2 id="examples">Examples</h2>

      <h3 id="grid-and-hover">Horizontal grid lines and column hover</h3>
      <p>
        Hover either color in a column: both stacked segments stay highlighted
        while the other time bins dim. Horizontal grid lines make their totals
        easier to compare. Move off the chart to restore every column.
      </p>
      <section aria-label="Histogram grid and hover example">
        <TemporalHistogramHoverExample />
        <CodeBlock code={temporalHistogramHoverCode} language="tsx" />
      </section>
      <p>
        <code>showGrid</code> enables the grid; <code>grid: false</code> on the
        bottom axis removes vertical lines. <code>hoverHighlight</code> matches
        the whole time bin, including all its stacked categories. These props
        work on both <code>TemporalHistogram</code> and <code>RealtimeHistogram</code>.
      </p>

      <h3 id="column-tooltip">Column tooltip for every category</h3>
      <p>
        Set <code>tooltip="multi"</code> to list every stacked category in the
        hovered time bin, from bottom to top, with the bin total. The tooltip
        responds anywhere in the column, including the space above a short stack
        and the gap between bars; an empty bin shows nothing.
      </p>
      <section aria-label="Histogram column tooltip example">
        <TemporalHistogramMultiTooltipExample />
        <CodeBlock code={temporalHistogramMultiTooltipCode} language="tsx" />
      </section>
      <p>
        Custom <code>{'tooltip={{ mode: "multi", content }}'}</code> content receives
        {" "}<code>allSeries</code> rows (<code>group</code>, <code>value</code>,
        {" "}<code>color</code>, <code>datum</code>) and the bin's range and{" "}
        <code>categories</code>; <code>getSourceRows(datum)</code> returns the
        bin's authored rows.
      </p>

      <h3 id="value-bands">Value-banded fills</h3>
      <p>
        <code>valueBands</code> colors each bar by the value ranges it
        crosses. Here a bar is solid up to the soft limit, amber-hatched up to
        the hard limit, and red-hatched above it. Bands are ordered by{" "}
        <code>upTo</code>, and a last band without <code>upTo</code> covers
        every higher value. A band's <code>fill</code> is a color or a{" "}
        <Link to="/features/style-rules">HatchFill</Link>.
      </p>
      <section aria-label="Histogram value bands example">
        <TemporalHistogramValueBandsExample />
        <CodeBlock code={temporalHistogramValueBandsCode} language="tsx" />
      </section>
      <p>
        Each bar is still one mark with its bin's datum, so hover, selection,{" "}
        <code>hoverHighlight</code>, and tooltips treat it as a single bin.
        Values no band covers keep the bar's own <code>fill</code>. Stacked bins
        (<code>categoryAccessor</code>) ignore <code>valueBands</code>.
      </p>

      <h3 id="zones">Zones, ladders and means</h3>
      <p>
        <code>xZones</code> splits the time axis into zones that share the width
        by weight instead of span, so the last hour can get as much room as the
        rest of the day. A <code>binSize</code> array is a ladder: each zone uses
        the smallest size whose bars are at least <code>minBarWidth</code> px
        wide, and keeps it while its bars stay near that width.{" "}
        <code>aggregation="mean"</code> averages readings instead of summing them,
        for a rate or a gauge. Press a zone below to give it most of the width:
        the axis, the bars and their ticks ease together.
      </p>
      <section aria-label="Histogram zones example">
        <TemporalHistogramZonesExample />
        <CodeBlock code={temporalHistogramZonesCode} language="tsx" />
      </section>
      <p>
        Each bar's datum carries its <code>zone</code> (the label, else the
        index), so a style rule can mark one zone as a{" "}
        <Link to="/features/data-states">data state</Link>. The laid-out zones are
        on <code>ref.current.getScales().xZones</code> and on the{" "}
        <code>scales</code> passed to <code>frameProps.foregroundGraphics</code>,
        for overlays that follow them. So are the bins as drawn, on{" "}
        <code>scales.xBins</code>: each one's start, end, value, row count and
        zone, after a sliver at a zone edge has joined its neighbour, so a peak
        marker or an edge along the bar tops never has to rebuild the bin grid.
      </p>

      <h3 id="bin-boundaries">Bins of uneven width</h3>
      <p>
        <code>binBoundaries</code> takes the bin edges in place of{" "}
        <code>binSize</code>, for bins that aren't all one size: calendar months,
        the nice ticks of a scale, or bins counted elsewhere (pass their edges and
        one row per bin). Each bin runs from one edge to the next and includes its
        start; the last also includes its end. Rows outside the edges are left
        out, and the time axis spans the edges unless <code>timeExtent</code> is
        set. A <code>snap: "bin"</code> brush keeps its range on the edges, from
        a drag or from the arrow keys. With <code>xZones</code>, each bin reports the
        label or index of the zone containing its start, even if the bin crosses into the next zone.
      </p>
      <section aria-label="Histogram bin boundaries example">
        <TemporalHistogramBoundariesExample />
        <CodeBlock code={temporalHistogramBoundariesCode} language="tsx" />
      </section>

      <h3 id="stacked-bars">Stacked Bars by Category</h3>
      <p>
        Use <code>categoryAccessor</code> and <code>colors</code> to stack
        bars by category within each bin. The stack order follows the key
        order of the <code>colors</code> object.
      </p>

      <StackedBarDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`const categories = ["errors", "warnings", "info"]

useEffect(() => {
  const id = setInterval(() => {
    const cat = categories[indexRef.current % 3]
    chartRef.current?.push({
      time: Math.floor(indexRef.current++ / 3),
      value: Math.floor(Math.random() * 10) + 1,
      category: cat
    })
  }, 30)
  return () => clearInterval(id)
}, [])

<RealtimeHistogram
  ref={chartRef}
  binSize={20}
  categoryAccessor="category"
  colors={{ errors: "#dc3545", warnings: "#fd7e14", info: "#007bff" }}
  windowSize={200}
/>`}
          language="jsx"
        />
      </div>

      <h3 id="styled-bars">Custom Bar Styling</h3>
      <p>
        Control the appearance with <code>fill</code>, <code>stroke</code>,
        and <code>gap</code> to create distinct visual styles.
      </p>

      <StyledBarDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`useEffect(() => {
  const id = setInterval(() => {
    const i = indexRef.current++
    chartRef.current?.push({
      time: i,
      value: Math.floor(Math.abs(Math.sin(i * 0.04)) * 50) + 5
    })
  }, 30)
  return () => clearInterval(id)
}, [])

<RealtimeHistogram
  ref={chartRef}
  binSize={20}
  fill="#28a745"
  stroke="#1e7e34"
  gap={2}
  windowSize={200}
/>`}
          language="jsx"
        />
      </div>

      {/* Brush */}
      <h2 id="brush">Brushable Selection</h2>

      <h3 id="static-brush">Static Data with Brush</h3>
      <p>
        Toggle between static <code>data</code> and streaming push API. In static
        mode, 100 pre-generated points are rendered with <code>brush="x"</code>.
        The selected time range is displayed below the chart.
      </p>

      <StaticDataDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`<RealtimeHistogram
  data={staticData}
  binSize={10}
  fill="#007bff"
  brush="x"
  onBrush={(extent) => console.log(extent)}
/>`}
          language="jsx"
        />
      </div>

      <h3 id="streaming-brush">Streaming Brush with Bin Snapping</h3>
      <p>
        In streaming mode, the brush tracks with the data. When selected bins
        scroll off the left edge, the brush shrinks. When all selected bins are
        evicted, the brush clears automatically. Use{" "}
        <code>snap: "bin"</code> to snap to bin boundaries on mouse-up. The arrow
        keys then move each end to the bin edge nearest their usual step, and at
        least one bin.
      </p>

      <StreamingBrushDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`<RealtimeHistogram
  ref={chartRef}
  binSize={20}
  fill="#6f42c1"
  brush={{ dimension: "x", snap: "bin" }}
  onBrush={(extent) => setBrushExtent(extent)}
/>`}
          language="jsx"
        />
      </div>

      <h3 id="linked-brush">Cross-Chart Brush Filtering</h3>
      <p>
        Wrap both charts in <code>&lt;LinkedCharts&gt;</code>. The histogram
        writes its brush extent to the <code>"timeRange"</code> selection via{" "}
        <code>linkedBrush</code>. A child component reads it with{" "}
        <code>useFilteredData</code>. The base layer always renders all
        data as a thin faded line; when a brush is active, a bold
        gradient-filled area for the filtered subset is overlaid on top.
      </p>

      <LinkedBrushDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`import { LinkedCharts, RealtimeHistogram,
  LineChart, AreaChart, useFilteredData } from "semiotic"

// Consumer component — must be inside <LinkedCharts>
function FilteredOverlay({ allData, width }) {
  const filtered = useFilteredData(allData, "timeRange")
  const hasBrush = filtered.length < allData.length

  return (
    <div style={{ position: "relative" }}>
      {/* Base: always-faded thin line, stable across brush on/off */}
      <LineChart data={allData} xAccessor="time" yAccessor="value"
        color="#c4cdd8" lineWidth={1} width={width} height={200}
        frameProps={{ xExtent, yExtent, showAxes: true }} />
      {/* Overlay: bold gradient-filled area for brushed range.
          background: "transparent" keeps the base layer visible. */}
      {hasBrush && filtered.length > 1 && (
        <div style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          <AreaChart data={filtered} xAccessor="time" yAccessor="value"
            color="#007bff"
            gradientFill={{ stops: [
              { offset: 0, opacity: 0.8 },
              { offset: 1, opacity: 0.05 },
            ] }}
            areaOpacity={0.35} showLine lineWidth={2}
            width={width} height={200}
            frameProps={{ xExtent, yExtent, showAxes: false,
                          background: "transparent" }} />
        </div>
      )}
    </div>
  )
}

// Dashboard
<LinkedCharts>
  <RealtimeHistogram ref={histRef} binSize={20}
    brush={{ dimension: "x", snap: "bin" }}
    linkedBrush="timeRange" />
  <FilteredOverlay allData={allData} width={600} />
</LinkedCharts>`}
          language="jsx"
        />
      </div>

      <h3 id="stacked-brush">Stacked Histogram → Multi-Line Filtering</h3>
      <p>
        A stacked histogram with three categories (<code>errors</code>,{" "}
        <code>warnings</code>, <code>info</code>) drives a line chart
        that splits into three colored lines. The base layer always
        renders all categories with a faded <code>colorScheme</code>;
        when a brush is active, a bold overlay using the full-opacity
        scheme is drawn on top. A fixed <code>margin</code> on both
        charts keeps them aligned.
      </p>

      <StackedBrushDemo />
      <div style={{ marginTop: 8 }}>
        <CodeBlock
          code={`import { LinkedCharts, RealtimeHistogram,
  LineChart, useFilteredData } from "semiotic"

const COLORS = { errors: "#dc3545", warnings: "#fd7e14", info: "#007bff" }
const SCHEME = Object.values(COLORS)
const SCHEME_FADED = [
  "rgba(220, 53, 69, 0.25)",
  "rgba(253, 126, 20, 0.25)",
  "rgba(0, 123, 255, 0.25)",
]
const MARGIN = { top: 10, right: 110, bottom: 40, left: 50 }

function FilteredMultiLineOverlay({ allData, width }) {
  const filtered = useFilteredData(allData, "catBrush")
  const hasBrush = filtered.length < allData.length

  return (
    <div style={{ position: "relative" }}>
      {/* Base: always-faded colored lines + axes + legend */}
      <LineChart data={allData} xAccessor="time" yAccessor="value"
        lineBy="category" colorBy="category" colorScheme={SCHEME_FADED}
        lineWidth={1} width={width} height={220}
        margin={MARGIN} showLegend showGrid
        frameProps={{ xExtent, yExtent, showAxes: true }} />
      {/* Overlay: bold colored lines for brushed range.
          background: "transparent" keeps the base layer visible. */}
      {hasBrush && filtered.length > 1 && (
        <div style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          <LineChart data={filtered} xAccessor="time" yAccessor="value"
            lineBy="category" colorBy="category" colorScheme={SCHEME}
            lineWidth={3} width={width} height={220}
            margin={MARGIN} showLegend={false}
            frameProps={{ xExtent, yExtent, showAxes: false,
                          background: "transparent" }} />
        </div>
      )}
    </div>
  )
}

<LinkedCharts>
  <RealtimeHistogram ref={histRef} binSize={20}
    categoryAccessor="category" colors={COLORS}
    brush={{ dimension: "x", snap: "bin" }}
    linkedBrush="catBrush" />
  <FilteredMultiLineOverlay allData={allData} width={600} />
</LinkedCharts>`}
          language="jsx"
        />
      </div>

      {/* Props */}
      <h2 id="linked-mirrored">Linked hover and mirrored histograms</h2>
      <p>
        Hover a category bar or line to highlight its series. Hover a time bin to
        highlight the source observations on the line. The two histograms below
        share the same zero baseline: North grows upward and South grows downward.
      </p>
      <TemporalHistogramLinkedExample />
      <p>
        Use <code>{'linkedHover={{ name: "detail", mode: "field", fields: ["time", "category"] }}'}</code>
        {" "}on the histogram and <code>{'selection={{ name: "detail", unselectedOpacity: 0.12 }}'}</code>
        {" "}on the line inside <code>LinkedCharts</code>. Set <code>showPoints</code>
        {" "}on the line to distinguish matching observations. Bins publish authored
        source field values, including every time key when several rows share a bin.
        Fields directly on a bin (<code>binStart</code>, <code>binEnd</code>,
        {" "}<code>total</code>, and stacked <code>category</code>) take precedence.
        Moving off a mark clears the hover selection.
      </p>
      <p>
        With <code>selection</code>, a bin also matches a selected time anywhere inside
        {" "}<code>[binStart, binEnd)</code> on its time field (the string{" "}
        <code>timeAccessor</code>, else <code>time</code>), even when no row carries
        that exact time, so hovering a linked line chart highlights the bin it falls in.
        Selected times may be numbers, Dates, or date strings. To find those bins outside
        the chart (for example to open a tooltip on the matched bin), pass each bin through
        {" "}<code>histogramBinSelectionDatum(timeField)</code> from <code>semiotic/realtime</code>
        {" "}or <code>semiotic/utils</code> before testing it with{" "}
        <code>useSelection().predicate</code>.
      </p>
      <p>
        For application events, <code>onHover</code> receives a hover object whose
        {" "}<code>data</code> contains those bin fields, or <code>null</code> on exit.
        {" "}<code>onObservation</code> provides the standard hover and hover-end
        observation events. A field join selects matching rows; use
        {" "}<code>mode: "x-position"</code> with <code>xField</code> for a linked crosshair.
      </p>
      <p>
        A stacked segment's datum also carries <code>categories</code>: every non-zero
        category in its bin, bottom to top, as <code>{"{ category, value }"}</code> entries.
        {" "}<code>getSourceRows(datum)</code> from <code>semiotic/realtime</code> or
        {" "}<code>semiotic/utils</code> returns the authored rows behind a bin, a segment,
        or a <code>categories</code> entry, and accepts the hover object as well. Tooltip
        content, observations, and tap-to-lock linked hover keep those rows.
      </p>
      <CodeBlock language="jsx" code={`import { LinkedCharts } from "semiotic/ai"
import { LineChart } from "semiotic/xy"
import { TemporalHistogram } from "semiotic/realtime"

<LinkedCharts>
  <LineChart data={rows} xAccessor="time" yAccessor="value"
    lineBy="category" colorBy="category" showPoints responsiveWidth
    selection={{ name: "detail", unselectedOpacity: 0.12 }} />
  <TemporalHistogram data={rows} binSize={10} responsiveWidth
    categoryAccessor="category"
    linkedHover={{ name: "detail", mode: "field", fields: ["time", "category"] }}
    onHover={hover => console.log(hover?.data)} />
</LinkedCharts>`} />
      <p>
        For a shared time crosshair, use <code>mode: "x-position"</code> and
        <code>xField: "time"</code> on both charts. Tables can read and set the
        same position with <code>useLinkedCrosshair("time")</code> from
        <code>semiotic/ai</code>, <code>semiotic/xy</code>, or <code>semiotic/realtime</code>.
        The hook returns <code>{"{ position, setPosition }"}</code>; position is
        <code>{"{ xValue, sourceId, locked? } | null"}</code>. Set
        <code>{"{ xValue: timestamp, locked: true }"}</code> to lock from a table,
        or <code>null</code> to clear. Click and Escape update the same lock.
      </p>
      <CodeBlock language="tsx" code={`import { useState } from "react"
import { LinkedCharts, type CrosshairPosition } from "semiotic/ai"
import { LineChart } from "semiotic/xy"
import { TemporalHistogram } from "semiotic/realtime"

function HealthCharts({ rows }: { rows: { time: number; value: number }[] }) {
  const [position, setPosition] = useState<CrosshairPosition | null>(null)
  const linkedHover = { name: "time", mode: "x-position" as const, xField: "time" }

  return (
    <LinkedCharts crosshair={{ name: "time", position, onPositionChange: setPosition }}>
      <LineChart data={rows} xAccessor="time" yAccessor="value" linkedHover={linkedHover} />
      <TemporalHistogram data={rows} binSize={10} binAlign="center" linkedHover={linkedHover} />
      <HealthTable position={position} onPositionChange={setPosition} />
    </LinkedCharts>
  )
}`} />
      <p>
        Passing <code>position</code> makes the named crosshair controlled:
        <code>null</code> hides it and <code>undefined</code> uses internal state.
        <code>onPositionChange</code> reports hover, leave, click, Escape, and table
        requests; accepting the callback value updates controlled charts.
        Crosshair names are scoped to their <code>LinkedCharts</code> parent.
      </p>
      <p>
        For mirrored charts, use identical <code>timeExtent</code>,
        {" "}<code>valueExtent</code>, <code>binSize</code>, and left/right margins.
        Hide the upper time axis with <code>{'showTimeAxis={false}'}</code>; its bottom
        margin defaults to zero. Set the lower chart's top margin to zero and
        {" "}<code>direction="down"</code>. Keep the value extent ascending on both
        halves: Semiotic reverses the lower domain. Both halves must have the same
        plot height (allow extra outer height for the lower time axis).
      </p>
      <CodeBlock language="jsx" code={`const shared = {
  binSize: 10, timeExtent: [0, 30], valueExtent: [0, 12],
  responsiveWidth: true, showLegend: false
}
<>
  <TemporalHistogram {...shared} data={north} height={100}
    showTimeAxis={false} margin={{ left: 48, right: 20, top: 0 }} />
  <TemporalHistogram {...shared} data={south} height={128} direction="down"
    margin={{ left: 48, right: 20, top: 0, bottom: 28 }} />
</>`} />
      <p>
        <code>responsiveWidth</code> and <code>responsiveHeight</code> measure the
        container before browser paint and follow later resizes. A responsive
        height needs a parent with a definite height. <code>{'showValueAxis={false}'}</code>
        {" "}removes the default left margin. Explicit margins remain authoritative.
        For axis placement and formatting, use the shared XY <code>axes</code>
        {" "}config, for example <code>{'axes={[{ orient: "top" }, { orient: "left", visible: false }]}'}</code>.
        This overrides the histogram visibility conveniences. Other XY charts
        accept the same config through <code>frameProps.axes</code>.
      </p>

      <h2 id="props">Props</h2>

      <PropTable componentName="RealtimeHistogram" props={RealtimeHistogramProps} />

      {/* Graduating to the Frame */}
      <h2 id="graduating">When to Use the Frame</h2>

      <p>
        Use <Link to="/frames/realtime-frame">StreamXYFrame</Link> directly for custom bin
        aggregation, mixed chart types, or advanced annotation logic.{" "}
        <code>RealtimeHistogram</code> delegates to a configured <code>StreamXYFrame</code>.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "24px" }}>
        <div>
          <h4 style={{ marginTop: 0, color: "var(--tier-charts)" }}>Chart (simple)</h4>
          <CodeBlock
            code={`import { RealtimeHistogram } from "semiotic"

<RealtimeHistogram
  ref={chartRef}
  data={eventStream}
  binSize={5000}
  timeAccessor="time"
  valueAccessor="count"
  fill="#007bff"
  gap={2}
  enableHover
/>`}
            language="jsx"
          />
        </div>
        <div>
          <h4 style={{ marginTop: 0, color: "var(--tier-frames)" }}>Frame (full control)</h4>
          <CodeBlock
            code={`import { StreamXYFrame } from "semiotic"

<StreamXYFrame
  ref={frameRef}
  chartType="bar"
  data={eventStream}
  binSize={5000}
  timeAccessor="time"
  valueAccessor="count"
  barStyle={{
    fill: "#007bff",
    gap: 2
  }}
  hoverAnnotation={true}
  showAxes={true}
  size={[500, 300]}
/>`}
            language="jsx"
          />
        </div>
      </div>

      <p>
        The <code>categoryAccessor</code> and <code>colors</code> props on
        RealtimeHistogram map directly to <code>categoryAccessor</code> and{" "}
        <code>barColors</code> on StreamXYFrame for stacked bar support.
      </p>

      <h2 id="related">Related</h2>

      <ul>
        <li>
          <Link to="/charts/realtime-line-chart">RealtimeLineChart</Link> —
          streaming continuous line for time-series data
        </li>
        <li>
          <Link to="/charts/realtime-swarm-chart">RealtimeSwarmChart</Link> —
          individual data points as a streaming scatter/swarm
        </li>
        <li>
          <Link to="/charts/realtime-waterfall-chart">RealtimeWaterfallChart</Link> —
          cumulative deltas as connected rising and falling bars
        </li>
        <li>
          <Link to="/frames/realtime-frame">StreamXYFrame</Link> — the
          underlying Frame with full control over every rendering detail
        </li>
        <li>
          <Link to="/charts/bar-chart">BarChart</Link> — for static (non-realtime)
          bar chart visualization
        </li>
      </ul>
    </PageLayout>
  )
}
