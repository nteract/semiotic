import { REACT_NODE_TYPES, type ChartSpec } from "./chartSpecCore"
import { BIG_NUMBER_SIZES } from "./chartSizeDefaultsValue"

export const VALUE_CHART_SPECS: Record<string, ChartSpec> = {
  BigNumber: {
    name: "BigNumber",
    category: "value",
    description: "Value component, not a chart HOC: render one focal number with optional comparison / target / threshold zones and four layout modes (tile / presentation / inline / thumbnail). Do not add chart-only props such as `title` or `accessibleTable`; use `label`, `description`, and `summary` for accessible text. Ships with NO chart-family dependency — embed your own Semiotic chart via two slots: `trendSlot` for wide / rectangular charts (LineChart, AreaChart) under the value, and `chartSlot` for square charts (DonutChart, PieChart, Scatterplot, Treemap) beside the value. The slot context exposes the resolved threshold colour + sentiment + push buffer so embedded charts can theme-link. Forward-looking POC for a future SingleValueFrame.",
    // `value` is NOT in `required` — null / undefined route
    // the card into its documented empty state. Marking required would
    // make validateProps reject legitimate optional-data usages like
    // `<BigNumber value={data?.revenue} />`.
    required: [],
    dataShape: "none",
    dataAccessors: [],
    // BigNumber is a plain React component and doesn't consume the
    // chart-frame prop bag (margin, title, showLegend/Grid, colorBy,
    // tooltip, annotations, axisExtent, frameProps). Listing the few
    // common-bag props it DOES use
    // explicitly here keeps the AI schema honest.
    propBags: [],
    ownProps: {
      width: { type: ["number", "string"], default: BIG_NUMBER_SIZES.tile.width, description: "Reserved width in pixels (or any CSS length). Use resolveChartSize for mode defaults; inline mode is auto-sized." },
      height: { type: ["number", "string"], default: BIG_NUMBER_SIZES.tile.height, description: "Reserved height in pixels (or any CSS length). Use resolveChartSize for mode defaults; inline mode is auto-sized." },
      className: { type: "string", description: "Composed with the BEM root class on the outer container." },
      chartId: { type: "string", description: "Stable identifier surfaced on observation events." },
      description: { type: "string", description: "Override the auto-generated accessible label sentence." },
      summary: { type: "string", description: "Screen-reader-only supplement appended after the accessible label." },
      loading: { type: "boolean", description: "Show the loading skeleton overlay." },
      loadingLabel: { type: "string", omitFromSchema: true, description: "Accessible name of the default React loading skeleton." },
      loadingContent: { type: REACT_NODE_TYPES, omitFromSchema: true, description: "ReactNode override for loading state; false suppresses it." },
      emptyContent: { type: REACT_NODE_TYPES, omitFromSchema: true, description: "ReactNode shown when value is null, undefined, or NaN; false suppresses it." },
      value: { type: "number", description: "The focal number this card exists to display" },
      label: { type: "string", description: 'Top-line descriptor rendered above the value, or below it with labelPosition: "bottom"' },
      caption: { type: "string", description: "Secondary descriptor, smaller, below the label" },
      format: { type: ["string", "function"], enum: ["number", "currency", "percent", "compact", "duration"] as const, default: "number", description: "Number-format shortcut or React-only custom formatter. Percent treats the value as a ratio and multiplies by 100." },
      locale: { type: "string", default: "en-US", description: "BCP-47 locale for Intl.NumberFormat" },
      currency: { type: "string", default: "USD", description: 'ISO 4217 code for format: "currency"'
      },
      precision: { type: "number", description: "maximumFractionDigits passed to Intl.NumberFormat" },
      prefix: { type: "string", description: "Prepend to formatted value" },
      suffix: { type: "string", description: "Append to formatted value" },
      unit: { type: "string", description:
          'Unit label rendered after the value as small text (e.g. "USD", "req/s")'
      },
      fraction: { type: "string", enum: ["normal", "muted"] as const, default: "normal", description: 'How the decimal part of the value is drawn. "muted" draws the decimal separator and the digits after it in the secondary text color at the same size. The accessible name is unchanged.' },
      comparison: { type: "object", description: "Comparison value: { value, label?, format?, direction? }. Drives the delta when explicit delta is not set." },
      target: { type: "object", description:
          'Target value: { value, label?, format?, direction? }. Renders "X% of target" next to the comparison row.'
      },
      meter: { type: ["boolean", "object"], description: 'Thin bar under the value: true fills toward target.value, or { max?, min?, dataState?: "settled"|"pending"|"projected", height?, color? }. max defaults to target.value, min to 0, height to 2 px, color to the value text color. A value past max fills the bar and draws its last 12% in the danger color. Drawn in tile and presentation modes; needs meter.max or target.' },
      delta: { type: "number", description: "Explicit delta override; bypasses comparison-derived subtraction" },
      deltaFormat: { type: ["string", "function"], enum: ["number", "currency", "percent", "compact", "duration"] as const, description: "Format the delta; defaults to format" },
      showDeltaPercent: { type: "boolean", default: true, description: "Render percent change next to absolute delta when a comparison is present" },
      direction: { type: "string", enum: ["higher-is-better", "lower-is-better", "neutral"] as const, default: "higher-is-better", description: "Default direction used to infer sentiment from the sign of the delta" },
      sentiment: { type: "string", enum: ["auto", "positive", "negative", "neutral"] as const, default: "auto", description:
          'Force sentiment; "auto" infers from direction + delta sign'
      },
      thresholds: { type: "array", description: "Threshold zones: [{ at, level, color?, label? }] ordered ascending by `at`. Resolved by highest `at` ≤ value. `level` maps to a semantic CSS variable (--semiotic-{success|warning|danger|info})." },
      chartSlot: { type: ["string", "number", "boolean", "array", "object", "function"], omitFromSchema: true, description: "Square chart to render beside the value — e.g. a DonutChart / PieChart / Scatterplot / Treemap. ReactNode or (ctx) => ReactNode; the function form receives the resolved level / color / sentiment / pushBuffer." },
      chartSize: { type: "number", description: "Pixel size reserved for chartSlot (rendered as a square). Mode-keyed defaults: 44 (tile) / 80 (presentation) — sparkline scale; pass a larger value for a hero anchor." },
      windowSize: { type: "number", default: 60, description: "Cap on the trend buffer when fed via push API" },
      mode: { type: "string", enum: ["tile", "presentation", "inline", "thumbnail"] as const, default: "tile", description: "Layout mode — chrome envelope around the value" },
      align: { type: "string", enum: ["start", "center", "end"] as const, description: "Horizontal alignment within the card" },
      padding: { type: ["number", "object"], description: "Inner padding: number for uniform, or { top, right, bottom, left }" },
      emphasis: { type: "string", enum: ["primary", "secondary"] as const, description:
          'Visual emphasis hint; "primary" spans two ChartGrid columns'
      },
      labelPosition: { type: "string", enum: ["top", "bottom"] as const, default: "top", description: 'Where the label and caption sit. "bottom" puts them in one row below the value and meter: label at the left, caption at the right.' },
      color: { type: "string", description: "Override the value text colour. CSS variables work." },
      background: { type: "string", description: "Card background. CSS variables work." },
      borderColor: { type: "string" },
      borderRadius: { type: ["number", "string"] },
      animate: { type: ["boolean", "object"], description:
          'Tween between value changes. true = 300ms ease-out + intro. Object: { duration?, easing?: "linear"|"ease-out", intro? }. intro: true counts up from zero, false skips it, a kind ("auto" counts up, "fade" fades the card in) or { kind?, duration?, delay? }; delay (ms) staggers a row of tiles. Static renders show the final card.',
        schema: {
          oneOf: [
            { type: "boolean" },
            {
              type: "object",
              properties: {
                duration: { type: "number", minimum: 0 },
                easing: { enum: ["linear", "ease-out"] },
                intro: {
                  oneOf: [
                    { type: "boolean" },
                    { enum: ["auto", "grow", "scale", "fade", "reveal"] },
                    {
                      type: "object",
                      properties: {
                        kind: { enum: ["auto", "grow", "scale", "fade", "reveal"] },
                        duration: { type: "number", minimum: 0 },
                        delay: { type: "number", minimum: 0 }
                      },
                      additionalProperties: false
                    }
                  ]
                }
              },
              additionalProperties: false
            }
          ]
        }
      },
      stalenessThreshold: { type: "number", description: "Mark stale (dimmed) when no push occurs for this many ms" },
      staleLabel: { type: "string", default: "stale" },
      headerSlot: { type: ["string", "number", "boolean", "array", "object", "function"], omitFromSchema: true, description: "Replace the entire header (label + caption) slot" },
      valueSlot: { type: ["string", "number", "boolean", "array", "object", "function"], omitFromSchema: true, description: "Replace the focal value slot" },
      deltaSlot: { type: ["string", "number", "boolean", "array", "object", "function"], omitFromSchema: true, description: "Replace the delta / comparison / target row" },
      trendSlot: { type: ["string", "number", "boolean", "array", "object", "function"], omitFromSchema: true, description:
          'Wide / rectangular chart embedded beneath the value — e.g. a LineChart / AreaChart in mode="sparkline". ReactNode or (ctx) => ReactNode; the function form receives the resolved level / color / sentiment / pushBuffer.'
      },
      footerSlot: { type: ["string", "number", "boolean", "array", "object", "function"], omitFromSchema: true, description: "Free-form footer below the trend" },
      onClick: { type: "function", omitFromSchema: true },
      onObservation: { type: "function", omitFromSchema: true },
      style: {
        type: "object",
        omitFromSchema: true,
        runtimeOnly: {
          kind: "react-only",
          reason:
            "React CSSProperties style the value wrapper and are intentionally outside the JSON chart-config contract.",
        },
      },
    },
    capabilities: {
      renderModes: ["svg"],
      supportsLegend: false,
      supportsSelection: false,
      supportsLinkedHover: false,
      // Push API exposes push/pushMany/clear/getValue/getData; updates
      // the focal value and feeds the auto-trend buffer.
      supportsPush: true,
      // The browser HOC is DOM-based; semiotic/server supplies a native,
      // standalone SVG renderer for the serializable value-card contract so
      // MCP previews and render evidence do not depend on foreignObject.
      supportsSSR: true,
      colorModel: "threshold",
      layoutMode: "synthetic",
      specialFeatures: [
        "threshold-zones", "value-only", "comparison", "target",
        "staleness", "intl-format", "chart-slot", "trend-slot",
        "native-value-svg",
      ],
    },
  },
}
