import { resolveAxisFreeMarginDefaults } from "../charts/shared/chartMode"
import type { Datum } from "../charts/shared/datumTypes"
import { createColorScale, getColor, getSize, DEFAULT_COLOR } from "../charts/shared/colorUtils"
import { getMinMax } from "../charts/shared/minMax"
import { filterSparseArray } from "../charts/shared/sparseArray"
import { GEO_BACKGROUND_AREA_STYLE } from "../charts/shared/geoStyleDefaults"
import { type ChartConfig, primitiveStyleOverrides } from "./serverChartConfigShared"
import { mergeShapeStyle } from "../charts/shared/mergeShapeStyle"
import { composeStyleRules, makeNodeRuleContext, type StyleRule } from "../charts/shared/styleRules"
import { buildFlowMapLineStyle } from "../charts/geo/flowMapLineStyle"
import { getSequentialInterpolator } from "../charts/shared/colorPalettes"
import { scaleSequential } from "d3-scale"
import type { GradientLegendConfig } from "../types/legendTypes"

/**
 * Build a geo symbol map's per-point base `pointStyle` (colorBy fill + sizeBy
 * radius), mirroring the client `ProportionalSymbolMap`/`DistanceCartogram`
 * exactly. The geo scene builder reads color and size from `pointStyle`.
 * Handles string and function `colorBy` accessors.
 */
function buildGeoPointBaseStyle(
  points: unknown,
  colorBy: string | ((d: Datum) => unknown) | undefined,
  colorScheme: string | string[] | Record<string, string> | undefined,
  opts: { sizeBy?: string | ((d: Datum) => number); sizeRange?: [number, number]; pointRadius?: number; fillOpacity: number; strokeWidth: number },
): (d: Datum) => Datum {
  const arr: Datum[] = Array.isArray(points) ? filterSparseArray(points) : []
  let colorScale: ((v: string) => string) | undefined
  if (colorBy) {
    // createColorScale keys off a string field; project a function accessor
    // onto a synthetic field so getColor(d, fn, scale) still resolves.
    const key = typeof colorBy === "string" ? colorBy : "__geoColorBy"
    const scaleData = typeof colorBy === "string" ? arr : arr.map((p) => ({ ...p, __geoColorBy: (colorBy as (d: Datum) => unknown)(p) }))
    colorScale = createColorScale(scaleData, key, colorScheme)
  }
  let sizeDomain: [number, number] = [0, 1]
  if (opts.sizeBy) {
    const acc = typeof opts.sizeBy === "function" ? opts.sizeBy : (d: Datum) => d?.[opts.sizeBy as string]
    const vals = arr.map(acc).filter((v): v is number => v != null && isFinite(v as number))
    if (vals.length > 0) sizeDomain = getMinMax(vals)
  }
  return (d: Datum): Datum => ({
    fill: colorBy && colorScale ? getColor(d, colorBy as string | ((x: Datum) => string), colorScale) : DEFAULT_COLOR,
    fillOpacity: opts.fillOpacity,
    stroke: "#fff",
    strokeWidth: opts.strokeWidth,
    r: opts.sizeBy ? getSize(d, opts.sizeBy, opts.sizeRange, sizeDomain) : (opts.pointRadius ?? 6),
  })
}

/** Flatten a GeoJSON feature's `properties` up so field thresholds can read them. */
function flattenFeature(f: Datum): Datum {
  return f && typeof f === "object" && (f as Datum).properties ? { ...(f as Datum).properties, ...f } : f
}

interface ChoroplethColorModel {
  domain: [number, number]
  colorScale: (value: number) => string
  valueAccessor: (feature: Datum) => number | undefined
}

/**
 * Resolve the choropleth's sequential color model for area fills and legends.
 * Unresolved reference-geography strings return undefined here and are
 * rejected by renderGeoFrame; callers must supply materialized features.
 */
function buildChoroplethColorModel(
  areas: unknown,
  valueAccessor: string | ((d: Datum) => number | undefined) | undefined,
  colorScheme: string | undefined,
): ChoroplethColorModel | undefined {
  if (!Array.isArray(areas)) return undefined
  const valAcc = (d: Datum): number | undefined =>
    typeof valueAccessor === "function"
      ? valueAccessor(d)
      : valueAccessor != null
        ? (d?.properties?.[valueAccessor] ?? d?.[valueAccessor]) as number | undefined
        : undefined
  let min = Infinity
  let max = -Infinity
  for (const feature of filterSparseArray(areas)) {
    const v = valAcc(feature)
    if (v == null || !isFinite(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  const domain: [number, number] = [
    Number.isFinite(min) ? min : 0,
    Number.isFinite(max) ? max : 1,
  ]
  const scale = scaleSequential(getSequentialInterpolator(colorScheme)).domain(domain)
  return {
    domain,
    colorScale: (value) => scale(value),
    valueAccessor: valAcc,
  }
}

function buildChoroplethAreaStyle(
  model: ChoroplethColorModel | undefined,
  areaOpacity: number,
): ((f: Datum) => Datum) | undefined {
  if (!model) return undefined
  return (f: Datum): Datum => {
    const v = model.valueAccessor(f)
    return {
      fill: v != null && isFinite(v) ? model.colorScale(v) : "#ccc",
      stroke: "#999",
      strokeWidth: 0.5,
      fillOpacity: areaOpacity,
    }
  }
}

// ── Geo Charts ─────────────────────────────────────────────────────────

export const choroplethMap: ChartConfig = {
  frameType: "geo",
  layout: { margin: (_props, resolved) => resolveAxisFreeMarginDefaults(resolved) },
  buildProps: (data, colorBy, colorScheme, common, rest) => {
    const scheme = typeof colorScheme === "string" ? colorScheme : "blues"
    const colorModel = buildChoroplethColorModel(
      rest.areas,
      rest.valueAccessor,
      scheme,
    )
    // Base sequential fill (CSR parity) — user `areaStyle` overrides it, matching
    // the client where the built-in fill is used unless a style fn is supplied.
    const baseAreaStyle =
      rest.areaStyle ??
      buildChoroplethAreaStyle(colorModel, rest.areaOpacity ?? 1)
    // Layer declarative style rules on top of the base fill (features flattened
    // so field thresholds can read `properties`; `ctx.value` = the feature value).
    const valAcc = (d: Datum): number | undefined =>
      typeof rest.valueAccessor === "function"
        ? rest.valueAccessor(d)
        : rest.valueAccessor != null
          ? (d?.properties?.[rest.valueAccessor] ?? d?.[rest.valueAccessor]) as number | undefined
          : undefined
    const areaStyle = rest.styleRules
      ? composeStyleRules(baseAreaStyle, rest.styleRules, (raw: Datum) => ({ value: valAcc(raw) }), flattenFeature)
      : baseAreaStyle
    const gradientLegend = common.showLegend !== false && colorModel
      ? {
          gradient: {
            colorFn: colorModel.colorScale,
            domain: colorModel.domain,
            format: rest.legendFormat,
            label: typeof rest.valueAccessor === "string" ? rest.valueAccessor : "value",
          } satisfies GradientLegendConfig,
        }
      : undefined
    return {
      areas: rest.areas,
      projection: rest.projection || "equalEarth",
      // Top-level stroke/strokeWidth/opacity apply last, as on the HOC.
      areaStyle: mergeShapeStyle(areaStyle as (d: Datum) => Datum, primitiveStyleOverrides(rest)),
      valueAccessor: rest.valueAccessor,
      colorScheme: scheme,
      graticule: rest.graticule,
      fitPadding: rest.fitPadding,
      ...common,
      ...(common.legend === undefined && gradientLegend ? { legend: gradientLegend } : {}),
    }
  },
}

export const proportionalSymbolMap: ChartConfig = {
  frameType: "geo",
  layout: { margin: (_props, resolved) => resolveAxisFreeMarginDefaults(resolved) },
  buildProps: (data, colorBy, colorScheme, common, rest) => {
    const points = data || rest.points
    // Base per-point fill/size (CSR parity) — user `pointStyle` overrides it.
    const basePointStyle =
      rest.pointStyle ??
      buildGeoPointBaseStyle(points, colorBy as string | ((d: Datum) => unknown) | undefined, colorScheme, {
        sizeBy: rest.sizeBy,
        sizeRange: rest.sizeRange || [3, 30],
        fillOpacity: 0.7,
        strokeWidth: 0.5,
      })
    const pointStyle = rest.styleRules
      ? composeStyleRules(
          basePointStyle,
          rest.styleRules,
          makeNodeRuleContext(
            colorBy as string | ((d: Datum) => unknown) | undefined,
            rest.sizeBy as string | ((d: Datum) => unknown) | undefined,
          ),
        )
      : basePointStyle
    return {
      points,
      xAccessor: rest.xAccessor || "lon",
      yAccessor: rest.yAccessor || "lat",
      areas: rest.areas,
      areaStyle: rest.areaStyle || GEO_BACKGROUND_AREA_STYLE,
      // Top-level stroke/strokeWidth/opacity apply last, as on the HOC.
      pointStyle: mergeShapeStyle(pointStyle as (d: Datum) => Datum, primitiveStyleOverrides(rest)),
      sizeBy: rest.sizeBy,
      colorBy,
      colorScheme,
      projection: rest.projection || "equalEarth",
      graticule: rest.graticule,
      fitPadding: rest.fitPadding,
      ...common,
    }
  },
}

/**
 * FlowMap expands `flows` (edges with source/target ids) + `nodes` (points
 * with coordinates) into the `lines` shape StreamGeoFrame expects, where
 * each line carries a `coordinates` array of two {x,y} endpoints.
 */
export const distanceCartogram: ChartConfig = {
  frameType: "geo",
  layout: { margin: (_props, resolved) => resolveAxisFreeMarginDefaults(resolved) },
  buildProps: (data, colorBy, colorScheme, common, rest) => {
    const points = data || rest.points
    const mode = common.__resolvedMode ?? rest.mode
    const isSparkline = mode === "sparkline"
    const basePointStyle =
      rest.pointStyle ??
      buildGeoPointBaseStyle(points, colorBy as string | ((d: Datum) => unknown) | undefined, colorScheme, {
        pointRadius: typeof rest.pointRadius === "number" ? rest.pointRadius : isSparkline ? 1.5 : 5,
        fillOpacity: 0.85,
        strokeWidth: 1,
      })
    const nodeIdAccessor = rest.nodeIdAccessor || "id"
    const cartogramLayout = rest.cartogramLayout
      || (isSparkline ? "strip" : "radial")
    const isStrip = cartogramLayout === "strip"
    const ruledStyle = rest.styleRules
      ? composeStyleRules(
          basePointStyle,
          rest.styleRules,
          makeNodeRuleContext(colorBy as string | ((d: Datum) => unknown) | undefined),
        )
      : basePointStyle
    const pointStyle = (d: Datum) => {
      const styled = typeof ruledStyle === "function" ? ruledStyle(d) : ruledStyle
      const id = typeof nodeIdAccessor === "function"
        ? (nodeIdAccessor as (row: Datum) => unknown)(d)
        : d[nodeIdAccessor as string]
      const isCenter = id != null && String(id) === String(rest.center)
      const radius = typeof styled.r === "number" ? styled.r : 5
      return {
        ...styled,
        fillOpacity: isCenter ? 1 : (styled.fillOpacity ?? 0.8),
        stroke: isCenter ? "var(--semiotic-text, #222)" : (styled.stroke ?? "#fff"),
        strokeWidth: isCenter ? 1.25 : (styled.strokeWidth ?? 1),
        r: isCenter ? radius * 1.35 : radius,
      }
    }
    return {
      points,
      lines: rest.lines,
      xAccessor: rest.xAccessor || "lon",
      yAccessor: rest.yAccessor || "lat",
      // Top-level stroke/strokeWidth/opacity apply last, as on the HOC.
      pointStyle: mergeShapeStyle(pointStyle, primitiveStyleOverrides(rest)),
      colorBy,
      colorScheme,
      projection: rest.projection || "mercator",
      graticule: rest.graticule,
      fitPadding: rest.fitPadding,
      projectionTransform: {
        center: rest.center,
        centerAccessor: nodeIdAccessor,
        costAccessor: rest.costAccessor,
        strength: rest.strength ?? 1,
        lineMode: rest.lineMode || "straight",
        layout: cartogramLayout,
      },
      ...common,
      cartogramChrome: {
        showRings: rest.showRings ?? true,
        showNorth: rest.showNorth ?? (isStrip ? false : !isSparkline),
        showRingLabels: rest.showRingLabels ?? (!isStrip && mode !== "context" && !isSparkline),
        costLabel: rest.costLabel,
      },
    }
  },
}

export const flowMap: ChartConfig = {
  frameType: "geo",
  layout: { margin: (_props, resolved) => resolveAxisFreeMarginDefaults(resolved) },
  buildProps: (data, colorBy, colorScheme, common, rest) => {
    // Accept flows either via the primary `data` arg (matches how
    // ProportionalSymbolMap / ChoroplethMap consume their data) or via
    // the explicit `rest.flows` escape hatch. `data` wins when both are
    // present so callers using the standard renderChart(_, { data }) shape
    // behave consistently with the rest of the registry.
    const flows: Array<Datum> =
      (Array.isArray(data) ? data : null) || rest.flows || []
    const nodes: Array<Datum> = filterSparseArray(rest.nodes)
    const nodeIdAccessor = rest.nodeIdAccessor || "id"
    const valueAccessor = rest.valueAccessor || "value"
    const xAccessorIn = rest.xAccessor || "lon"
    const yAccessorIn = rest.yAccessor || "lat"

    // Resolve accessors locally. Both strings and functions are valid per
    // the public FlowMap typings. Downstream StreamGeoFrame reads coords
    // via `xAccessor`/`yAccessor`, so we normalize everything (both the
    // synthesized line coordinates AND the passthrough points) into
    // canonical `{ x, y }` shape and hand the frame fixed string accessors.
    // That avoids the function-as-computed-key bug (where the key became
    // the stringified function source) and keeps line + point
    // accessor-resolution consistent.
    const xAcc = typeof xAccessorIn === "function" ? xAccessorIn : (d: Datum) => d[xAccessorIn]
    const yAcc = typeof yAccessorIn === "function" ? yAccessorIn : (d: Datum) => d[yAccessorIn]

    const projectedNodes: Array<Datum> = nodes.map(n => ({ ...n, x: xAcc(n), y: yAcc(n) }))
    const nodeLookup = new Map<string, Datum>()
    for (const node of projectedNodes) nodeLookup.set(String(node[nodeIdAccessor]), node)

    // Edge-color resolution — mirror the FlowMap HOC API. `edgeColorBy`
    // (domain-specific) wins over top-level `colorBy`; either can be a
    // string field or an accessor function. Resolution goes through the
    // shared `getColor` so named schemes ("category10", "blues", …) and
    // function-accessors that return literal CSS colors both behave
    // identically to the client-side FlowMap. Fallback color matches
    // the HOC's `DEFAULT_COLOR`; kept inline to avoid pulling hook
    // internals into the server config module.
    const FLOW_DEFAULT_COLOR = "#007bff"
    const edgeColorByIn = rest.edgeColorBy ?? colorBy
    const isFnEdgeColor = typeof edgeColorByIn === "function"

    const lines = flows
      .map(flow => {
        if (!flow || flow.source == null || flow.target == null) return null
        const src = nodeLookup.get(String(flow.source))
        const tgt = nodeLookup.get(String(flow.target))
        if (!src || !tgt) return null
        return {
          ...flow,
          coordinates: [
            { x: src.x, y: src.y },
            { x: tgt.x, y: tgt.y },
          ],
        }
      })
      .filter(Boolean) as Datum[]

    // Build an ordinal scale once so every line reuses the same category →
    // color mapping. For function accessors we synthesize a scratch field
    // on a cloned array solely to seed the scale's domain — the lines
    // themselves aren't mutated. `getColor` calls the user's function
    // fresh at resolution time and short-circuits for CSS-color returns
    // (so function accessors that return "#ff0000" or "red" literally
    // pass through instead of being mapped).
    const EDGE_COLOR_FIELD = "__flowMapEdgeColor"
    const colorScale = (() => {
      if (!edgeColorByIn) return null
      if (isFnEdgeColor) {
        const domainSeed = lines.map(l => ({
          [EDGE_COLOR_FIELD]: (edgeColorByIn as (d: Datum) => string)(l),
        }))
        return createColorScale(domainSeed, EDGE_COLOR_FIELD, colorScheme || "category10")
      }
      return createColorScale(lines, edgeColorByIn as string, colorScheme || "category10")
    })()
    const resolveEdgeColor = (d: Datum): string => {
      if (!edgeColorByIn || !colorScale) return FLOW_DEFAULT_COLOR
      return getColor(d, edgeColorByIn as string | ((d: Datum) => string), colorScale)
    }

    const valueVals = lines
      .map((line) => Number(line[valueAccessor] ?? 0))
      .filter((v) => Number.isFinite(v))
    const valueDomain = valueVals.length > 0 ? getMinMax(valueVals) : undefined
    const [widthMin, widthMax] = rest.edgeWidthRange ?? [1, 8]
    const edgeOpacity = rest.edgeOpacity ?? 0.6
    const edgeLinecap = rest.edgeLinecap ?? "round"
    // An explicit pointRadius sizes the endpoint dots, as on the HOC. The
    // unset default stays at this path's established 4.
    const flowPointRadius = typeof rest.pointRadius === "number" ? rest.pointRadius : 4

    return {
      lines,
      points: projectedNodes,
      colorBy: edgeColorByIn,
      legendCategorySource: "lines",
      xAccessor: "x",
      yAccessor: "y",
      lineDataAccessor: "coordinates",
      lineType: rest.lineType || "geo",
      flowStyle: rest.flowStyle || "basic",
      areas: rest.areas,
      areaStyle: rest.areaStyle || GEO_BACKGROUND_AREA_STYLE,
      projection: rest.projection || "equalEarth",
      graticule: rest.graticule,
      fitPadding: rest.fitPadding,
      colorScheme,
      // Top-level stroke/strokeWidth/opacity apply last to flows and
      // endpoint dots, as on the HOC.
      lineStyle: mergeShapeStyle(
        buildFlowMapLineStyle({
          valueAccessor,
          valueDomain,
          edgeWidthRange: [widthMin, widthMax],
          resolveStroke: resolveEdgeColor,
          edgeOpacity,
          edgeLinecap,
          styleRules: rest.styleRules as StyleRule[] | undefined,
        }) as (d: Datum) => Datum,
        primitiveStyleOverrides(rest)
      ),
      pointStyle: mergeShapeStyle(
        () => ({ fill: "#333", r: flowPointRadius, fillOpacity: 0.8 }),
        primitiveStyleOverrides(rest)
      ),
      ...common,
    }
  },
}
