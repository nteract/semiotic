import { ANNOTATION_LAYOUT_DESCRIPTION, PROP_BAGS, REACT_NODE_TYPES, type ChartPropSpec, type ChartSpec } from "./chartSpecCore"
import { STYLE_RULES_PROP_SPEC } from "./styleRulesWireSchema"

const VALUE_BANDS_PROP_SPEC = {
  type: "array",
  description:
    "Split each unstacked bar's fill at value edges: [{ upTo?: number, fill: color | { type: \"hatch\", background?, stroke?, lineWidth?, spacing?, angle?, lineOpacity? } }]. Bands are ordered by upTo; a last band without upTo covers every higher value, and values no band covers keep the bar fill. Each bar stays one mark with its bin datum. Stacked (categoryAccessor) bins ignore it."
} as const

const BIN_SIZE_WIRE_SCHEMA = {
  oneOf: [
    { type: "number", exclusiveMinimum: 0 },
    { type: "array", items: { type: "number", exclusiveMinimum: 0 }, minItems: 1 }
  ]
} as const

const AXIS_LINE_WIRE_SCHEMA = {
  type: "object",
  properties: {
    stroke: { type: "string" },
    strokeWidth: { type: "number" },
    strokeDasharray: { type: "string" },
    strokeOpacity: { type: "number" }
  },
  additionalProperties: false
} as const

/** Props shared by RealtimeHistogram and TemporalHistogram. */
const HISTOGRAM_BAR_PROP_SPECS: Record<string, ChartPropSpec> = {
  binSize: {
    type: ["number", "array"],
    description:
      "Time bin size in x units (ms on a time axis). Required unless binBoundaries is set. An array is a ladder, e.g. [60000, 300000, 900000, 3600000]: the chart uses the smallest size whose bins are at least minBarWidth px wide, per zone when xZones is set.",
    schema: BIN_SIZE_WIRE_SCHEMA
  },
  binBoundaries: {
    type: "array",
    description:
      "Bin edges in x units, for bins that aren't all one size: calendar months, nice ticks, or bins made elsewhere (pass their edges and one row per bin). Each bin runs from one boundary to the next and includes its start; the last also includes its end. Rows outside the first and last boundary are left out, and the time axis spans the boundaries unless timeExtent is set. Replaces binSize, the zones' own sizes, and binAlign; a snap: \"bin\" brush snaps to these edges.",
    schema: { items: { type: "number" }, minItems: 2 }
  },
  minBarWidth: {
    type: "number",
    default: 20,
    description: "With a ladder binSize: the narrowest a bin may be drawn, in px.",
    schema: { exclusiveMinimum: 0 }
  },
  aggregation: {
    type: "string",
    enum: ["sum", "count", "mean"] as const,
    default: "sum",
    description:
      'What each bin shows: "sum" adds valueAccessor; "count" counts events with a valid time and ignores valueAccessor, so streams without a numeric field still bin; "mean" averages valueAccessor over the bin\'s rows (a rate or gauge sampled several times per bin). Stacked segments are each category\'s mean.'
  },
  barWidth: {
    type: ["number", "object"],
    description:
      "Bar width inside its bin: a share of the bin (0–1), or { ratio?, min?, max? } to also limit it in px. Unset, bars fill their bins less gap.",
    schema: {
      oneOf: [
        { type: "number", exclusiveMinimum: 0, maximum: 1 },
        {
          type: "object",
          properties: {
            ratio: { type: "number", exclusiveMinimum: 0, maximum: 1 },
            min: { type: "number", minimum: 0 },
            max: { type: "number", exclusiveMinimum: 0 }
          },
          additionalProperties: false
        }
      ]
    }
  },
  roundedTop: {
    type: "number",
    description: "Corner radius in px for the end of each bar (or stack) away from the baseline.",
    schema: { minimum: 0 }
  },
  xZones: {
    type: "array",
    description:
      'Split the time axis into consecutive zones that share the plot width by weight instead of by span, e.g. [{ to: hourAgo, label: "Past" }, { to: now, label: "Live" }, { label: "Forecast", focus: true }]. Each zone starts where the previous one ends; the last runs to the axis end. weight sets relative width (default: the visible span), minShare the smallest share (default 0.15), focus: true gives the zone 0.6 of the width (or a number that share). A zone can set its own binSize. Each bin datum reports its zone (the label, else the index), so styleRules can match { field: "zone" }. Separators and labels are drawn by the chart; showLabel: false leaves the label to the caller. Ignored on a log axis.',
    schema: {
      items: {
        type: "object",
        properties: {
          to: { type: "number" },
          label: { type: "string" },
          weight: { type: "number", exclusiveMinimum: 0 },
          minShare: { type: "number", minimum: 0, maximum: 1 },
          focus: { oneOf: [{ type: "boolean" }, { type: "number", exclusiveMinimum: 0, maximum: 1 }] },
          binSize: BIN_SIZE_WIRE_SCHEMA,
          separator: { oneOf: [{ type: "boolean" }, AXIS_LINE_WIRE_SCHEMA] },
          showLabel: { type: "boolean" }
        },
        additionalProperties: false
      }
    }
  },
  brushExtent: { type: ["object", "null"], description: "Controlled brush selection { x?, y? }; null clears it." },
  onBrushEnd: { type: "function", omitFromSchema: true },
  frameProps: { type: "object", omitFromSchema: true }
}

export const REALTIME_CHART_SPECS: Record<string, ChartSpec> = {
  RealtimeLineChart: {
    name: "RealtimeLineChart",
    category: "realtime",
    description:
      "Streaming line chart rendered on canvas. Uses ref-based push API for high-frequency data.",
    required: [],
    dataShape: "realtime",
    dataAccessors: [],
    propBags: ["realtime"],
    ownProps: {
      tooltip: PROP_BAGS.common.tooltip,
      styleRules: STYLE_RULES_PROP_SPEC,
      stroke: { type: "string" },
      strokeWidth: { type: "number" },
      strokeDasharray: { type: "string" },
      opacity: { type: "number" },
      seriesAccessor: {
        type: ["string", "function"],
        description: "Split the line into series. Passed to the frame as groupAccessor.",
      },
      aggregate: {
        type: "object",
        description:
          "Windowed event-time aggregation. Push retention defaults to windowSize (200) per series; controlled snapshots remain complete unless retain is set. Emission is coalesced per animation frame. idleAdvance closes partial windows during idle. Structural changes, including enabling new sketches, replay controlled data or reset push history."
      },
      eventTime: {
        type: "object",
        description:
          "Out-of-order buffering with lateness and latePolicy. Optional maxFutureSkew rejects future-dated events; idleAdvance releases a quiet tail. Without idleAdvance, call RealtimeLineChartHandle.flush() at an ordering boundary."
      },
      transition: {
        type: "object",
        description: "Transition config: { duration, easing }. Pair with pointIdAccessor so a sliding window slides retained vertices instead of interpolating the path by index."
      }
    },
    capabilities: {
      renderModes: ["hybrid"],
      supportsLegend: true,
      supportsSelection: true,
      supportsLinkedHover: true,
      supportsPush: true,
      supportsSSR: true,
      colorModel: "categorical",
      layoutMode: "plugin",
      specialFeatures: ["live-stream"]
    }
  },

  RealtimeHistogram: {
    name: "RealtimeHistogram",
    category: "realtime",
    description:
      "Streaming bar chart with binned aggregation. Uses ref-based push API.",
    required: [],
    dataShape: "realtime",
    dataAccessors: [],
    propBags: ["realtime"],
    ownProps: {
      tooltip: {
        type: ["boolean", "string", "function", "object"],
        description:
          'Tooltip boolean, "multi" / { mode: "multi", content? } for every stacked category in the hovered bin, content function, or config. { content, chrome: "none" } declares consumer chrome; content receives authored data (bin data for histograms) with xValue/allSeries when present.'
      },
      showTimeAxis: { type: "boolean", description: "Show the time axis; false removes its default margin." },
      showGrid: { type: "boolean", default: false, description: "Show grid lines. Set grid: false on the bottom axis for horizontal lines only." },
      hoverHighlight: { type: "boolean", default: false, description: "Dim other time bins on hover. All stacked segments sharing binStart stay highlighted together; no category accessor is required." },
      showValueAxis: { type: "boolean", description: "Show the value axis; false removes its default margin." },
      axes: { type: "array", description: "Shared XY axes config: orient, visible, label, ticks, tickValues, grid. Its entries override showTimeAxis/showValueAxis; an orientation it leaves out still follows them." },
      styleRules: STYLE_RULES_PROP_SPEC,
      valueBands: VALUE_BANDS_PROP_SPEC,
      ...HISTOGRAM_BAR_PROP_SPECS,
      binAlign: {
        type: "string",
        enum: ["start", "center"] as const,
        default: "start",
        description: "Zero-anchored time bins: start uses [timestamp, timestamp + binSize); center uses [timestamp - binSize/2, timestamp + binSize/2). Automatic centered extents include whole edge bins; explicit timeExtent clips them."
      },
      direction: {
        type: "string",
        enum: ["up", "down"] as const,
        default: "up",
        description:
          'Bar growth direction. Use "down" for mirrored histograms; explicit valueExtent is reversed.'
      },
      categoryAccessor: {
        type: ["string", "function"],
        description: "Key for category grouping"
      },
      colors: {
        type: "object",
        description:
          "Category-to-color map. Active keys set stack and legend order first; remaining active categories are alphabetical."
      },
      fill: {
        type: "string",
        description:
          "Bar fill when uncategorized, and fallback for active categories missing from colors."
      },
      stroke: { type: "string" },
      strokeWidth: { type: "number" },
      opacity: { type: "number" },
      gap: { type: "number" },
      legend: {
        type: REACT_NODE_TYPES,
        omitFromSchema: true,
        description:
          "Additional React legend content composed after inferred categories."
      },
      brush: {
        type: ["boolean", "string", "object"],
        description:
          'Enable brush selection. true defaults to { dimension: "x", snap: "bin" }. String: "x". Object: { dimension, snap: "continuous"|"bin", snapDuring }.'
      },
      onBrush: {
        type: "function",
        description:
          "Callback when brush extent changes: (extent | null) => void"
      },
      linkedBrush: {
        type: ["string", "object"],
        description:
          "Cross-chart brush coordination via LinkedCharts. String: selection name. Object: { name, xField, yField }."
      },
      transition: {
        type: "object",
        description: "Transition config: { duration, easing }"
      }
    },
    capabilities: {
      renderModes: ["hybrid"],
      supportsLegend: true,
      supportsSelection: true,
      supportsLinkedHover: true,
      supportsPush: true,
      supportsSSR: true,
      colorModel: "categorical",
      layoutMode: "plugin",
      specialFeatures: ["live-stream", "brush"]
    }
  },

  TemporalHistogram: {
    name: "TemporalHistogram",
    category: "realtime",
    description:
      "Static-data temporal histogram with binned aggregation. Use when data is a bounded array rather than a push stream.",
    required: ["data"],
    dataShape: "array",
    dataAccessors: ["timeAccessor", "valueAccessor", "categoryAccessor"],
    propBags: ["realtimeStatic"],
    ownProps: {
      showTimeAxis: { type: "boolean", description: "Show the time axis; false removes its default margin." },
      showGrid: { type: "boolean", default: false, description: "Show grid lines. Set grid: false on the bottom axis for horizontal lines only." },
      hoverHighlight: { type: "boolean", default: false, description: "Dim other time bins on hover. All stacked segments sharing binStart stay highlighted together; no category accessor is required." },
      showValueAxis: { type: "boolean", description: "Show the value axis; false removes its default margin." },
      axes: { type: "array", description: "Shared XY axes config: orient, visible, label, ticks, tickValues, grid. Its entries override showTimeAxis/showValueAxis; an orientation it leaves out still follows them." },
      styleRules: STYLE_RULES_PROP_SPEC,
      valueBands: VALUE_BANDS_PROP_SPEC,
      data: { type: "array", description: "Array of temporal observations" },
      ...HISTOGRAM_BAR_PROP_SPECS,
      capacity: {
        type: "number",
        description:
          "Ring-buffer capacity alias inherited from RealtimeHistogram. TemporalHistogram auto-fits to data unless set.",
      },
      capacityMode: {
        type: "string",
        enum: ["sliding", "growing"] as const,
        description: "Alias for windowMode inherited from RealtimeHistogram.",
      },
      size: { type: "array", description: "[width, height] in pixels" },
      width: { type: "number", description: "Alias for size[0]" },
      height: { type: "number", description: "Alias for size[1]" },
      margin: {
        type: ["number", "object"],
        description: "Uniform numeric margin or object margin."
      },
      className: { type: "string" },
      timeAccessor: {
        type: ["string", "function"],
        description: "Field name or function returning a number, Date, or numeric/date string for time/x values"
      },
      valueAccessor: {
        type: ["string", "function"],
        description: "Key for y values"
      },
      binAlign: {
        type: "string",
        enum: ["start", "center"] as const,
        default: "start",
        description: "Zero-anchored time bins: start uses [timestamp, timestamp + binSize); center uses [timestamp - binSize/2, timestamp + binSize/2). Automatic centered extents include whole edge bins; explicit timeExtent clips them."
      },
      direction: {
        type: "string",
        enum: ["up", "down"] as const,
        default: "up",
        description:
          'Bar growth direction. Use "down" for mirrored histograms; explicit valueExtent is reversed.'
      },
      categoryAccessor: {
        type: ["string", "function"],
        description: "Key for category grouping"
      },
      colors: {
        type: "object",
        description: "Map of category to color string"
      },
      timeExtent: { type: "array" },
      valueExtent: { type: "array" },
      extentPadding: { type: "number" },
      showAxes: { type: "boolean" },
      background: { type: "string" },
      enableHover: { type: ["boolean", "object"] },
      tooltip: {
        type: ["boolean", "string", "function", "object"],
        description:
          'Tooltip boolean, "multi" / { mode: "multi", content? } for every stacked category in the hovered bin, content function, or config. { content, chrome: "none" } declares consumer chrome; content receives authored data (bin data for histograms) with xValue/allSeries when present.'
      },
      tooltipContent: { type: "function", omitFromSchema: true },
      onHover: { type: "function", omitFromSchema: true },
      annotations: { type: "array" },
      autoPlaceAnnotations: {
        type: ["boolean", "object"],
        description: ANNOTATION_LAYOUT_DESCRIPTION
      },
      responsiveRules: {
        type: "array",
        description:
          "Semantic responsive transforms applied before chart-mode defaults."
      },
      mobileSemantics: {
        type: "object",
        description:
          "Phone/mobile contract consumed by audits, recipes, adapters, and agents."
      },
      mobileInteraction: {
        type: ["boolean", "object"],
        description:
          "Touch-first interaction policy for phone-sized chart slots."
      },
      svgAnnotationRules: { type: "function", omitFromSchema: true },
      tickFormatTime: { type: "function", omitFromSchema: true },
      tickFormatValue: { type: "function", omitFromSchema: true },
      fill: { type: "string" },
      stroke: { type: "string" },
      strokeWidth: { type: "number" },
      opacity: { type: "number" },
      gap: { type: "number" },
      legend: {
        type: REACT_NODE_TYPES,
        omitFromSchema: true,
        description:
          "Additional React legend content composed after inferred categories."
      },
      transition: {
        type: "object",
        description: "Transition config: { duration, easing }"
      },
      linkedHover: { type: ["boolean", "string", "object"] },
      linkedBrush: {
        type: ["string", "object"],
        description:
          "Cross-chart brush coordination via LinkedCharts. String: selection name. Object: { name, xField, yField }."
      },
      brush: {
        type: ["boolean", "string", "object"],
        description:
          'Enable brush selection. true defaults to { dimension: "x", snap: "bin" }. String: "x". Object: { dimension, snap: "continuous"|"bin", snapDuring }.'
      },
      onBrush: {
        type: "function",
        description:
          "Callback when brush extent changes: (extent | null) => void",
        omitFromSchema: true
      }
    },
    capabilities: {
      renderModes: ["hybrid"],
      supportsLegend: true,
      supportsSelection: true,
      supportsLinkedHover: true,
      supportsPush: false,
      supportsSSR: true,
      colorModel: "categorical",
      layoutMode: "plugin",
      specialFeatures: ["brush"]
    }
  },

  RealtimeSwarmChart: {
    name: "RealtimeSwarmChart",
    category: "realtime",
    description:
      "Streaming swarm/scatter chart showing individual data points over time.",
    required: [],
    dataShape: "realtime",
    dataAccessors: [],
    propBags: ["realtime"],
    ownProps: {
      styleRules: STYLE_RULES_PROP_SPEC,
      categoryAccessor: { type: ["string", "function"] },
      colors: {
        type: "object",
        description: "Category-to-color map for dots."
      },
      radius: { type: "number" },
      fill: {
        type: "string",
        description:
          "Dot fill when uncategorized, and fallback for active categories missing from colors."
      },
      opacity: { type: "number" },
      stroke: { type: "string" },
      strokeWidth: { type: "number" },
      pointStyle: {
        type: "function",
        description:
          "Per-datum style callback. Overrides fill, stroke, strokeWidth, opacity, cursor, and radius via r.",
        omitFromSchema: true
      },
      yScaleType: {
        type: "string",
        enum: ["linear", "log", "symlog"],
        description:
          "Value-axis scale. symlog preserves zero and negative values while compressing large magnitudes."
      },
      transition: {
        type: "object",
        description: "Transition config: { duration, easing }"
      }
    },
    capabilities: {
      renderModes: ["hybrid"],
      supportsLegend: true,
      supportsSelection: true,
      supportsLinkedHover: true,
      supportsPush: true,
      supportsSSR: true,
      colorModel: "categorical",
      layoutMode: "plugin",
      specialFeatures: ["live-stream"]
    }
  },

  RealtimeWaterfallChart: {
    name: "RealtimeWaterfallChart",
    category: "realtime",
    description:
      "Streaming waterfall chart with positive/negative bars and connectors.",
    required: [],
    dataShape: "realtime",
    dataAccessors: [],
    propBags: ["realtime"],
    ownProps: {
      initialValue: { type: "number", default: 0, description: "Initial cumulative balance. Evicted deltas carry forward until clear() or controlled data replacement." },
      styleRules: STYLE_RULES_PROP_SPEC,
      positiveColor: { type: "string" },
      negativeColor: { type: "string" },
      connectorStroke: { type: "string" },
      connectorWidth: { type: "number" },
      gap: { type: "number" },
      stroke: { type: "string" },
      strokeWidth: { type: "number" },
      opacity: { type: "number" },
      transition: {
        type: "object",
        description: "Transition config: { duration, easing }"
      }
    },
    capabilities: {
      renderModes: ["hybrid"],
      supportsLegend: true,
      supportsSelection: true,
      supportsLinkedHover: true,
      supportsPush: true,
      supportsSSR: true,
      colorModel: "categorical",
      layoutMode: "plugin",
      specialFeatures: ["live-stream"]
    }
  },

  RealtimeHeatmap: {
    name: "RealtimeHeatmap",
    category: "realtime",
    description: "Streaming 2D heatmap with binned time and value aggregation.",
    required: [],
    dataShape: "realtime",
    dataAccessors: [],
    propBags: ["realtime"],
    ownProps: {
      styleRules: STYLE_RULES_PROP_SPEC,
      heatmapXBins: { type: "number" },
      heatmapYBins: { type: "number" },
      aggregation: { type: "string", enum: ["count", "sum", "mean"] as const },
      categoryAccessor: {
        type: ["string", "function"],
        description:
          "Optional category accessor retained on heatmap source rows."
      },
      colorScheme: {
        type: "string",
        enum: [
          "blues",
          "reds",
          "greens",
          "viridis",
          "oranges",
          "purples",
          "greys",
          "plasma",
          "inferno",
          "magma",
          "cividis",
          "turbo",
          "custom"
        ] as const
      },
      // Must be callable — see the Heatmap spec's note.
      customColorScale: { type: "function", omitFromSchema: true }
    },
    capabilities: {
      renderModes: ["hybrid"],
      supportsLegend: true,
      supportsSelection: true,
      supportsLinkedHover: true,
      supportsPush: true,
      supportsSSR: true,
      colorModel: "sequential",
      layoutMode: "plugin",
      specialFeatures: ["live-stream"]
    }
  }
}
