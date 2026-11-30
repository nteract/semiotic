import type { Datum } from "../charts/shared/datumTypes"
import { indexedXFormatter } from "../charts/shared/indexedXFormatter"
import { mergeShapeStyle } from "../charts/shared/mergeShapeStyle"
import { resolveTheme } from "./themeResolver"
import { composeStyleRules, makeXYRuleContext, type StyleRule } from "../charts/shared/styleRules"
import { buildXYLineBaseStyle } from "../charts/shared/xyLineStyle"
import {
  MULTI_AXIS_SERIES_FIELD,
  MULTI_AXIS_UNITIZED_FIELD,
  makeMultiAxisRuleContext,
  resolveMultiAxisSeriesColors,
} from "../charts/xy/multiAxisFields"
import { type ChartConfig } from "./serverChartConfigShared"

function multiAxisExtent(data: Datum[], accessor: string | ((d: Datum) => number) | undefined): [number, number] {
  const fn = typeof accessor === "function" ? accessor : (d: Datum) => Number(d[accessor || "y"])
  let min = Infinity
  let max = -Infinity
  for (const d of data) {
    const v = fn(d)
    if (typeof v === "number" && Number.isFinite(v)) {
      if (v < min) min = v
      if (v > max) max = v
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1]
  if (min === max) {
    const pad = min === 0 ? 1 : Math.abs(min) * 0.1
    return [min - pad, max + pad]
  }
  return [min, max]
}

export const multiAxisLineChart: ChartConfig = {
  frameType: "xy",
  buildProps: (data, _colorBy, colorScheme, common, rest) => {
    const rows = Array.isArray(data) ? data.filter((d): d is Datum => !!d && typeof d === "object") : []
    const series = Array.isArray(rest.series) ? rest.series as Array<{
      yAccessor?: string | ((d: Datum) => number)
      label?: string
      color?: string
      format?: (d: number) => string
      extent?: [number, number]
    }> : []
    const themeCategorical = resolveTheme(
      common.theme as Parameters<typeof resolveTheme>[0],
    ).colors.categorical
    const seriesColors = resolveMultiAxisSeriesColors(
      series,
      colorScheme as string | string[] | Record<string, string> | undefined,
      themeCategorical,
    )
    const isDual = series.length === 2
    const extents = series.map((s) => s.extent || multiAxisExtent(rows, s.yAccessor))
    const unitized: Datum[] = []
    for (const d of rows) {
      series.forEach((s, i) => {
        const fn = typeof s.yAccessor === "function" ? s.yAccessor : (row: Datum) => row[s.yAccessor as string]
        const val = fn(d)
        if (val == null || !Number.isFinite(Number(val))) return
        const numeric = Number(val)
        const extent = extents[i]
        const range = extent[1] - extent[0] || 1
        unitized.push({
          ...d,
          [MULTI_AXIS_UNITIZED_FIELD]: isDual ? (numeric - extent[0]) / range : numeric,
          [MULTI_AXIS_SERIES_FIELD]: s.label || `Series ${i + 1}`,
        })
      })
    }
    const formatAxisTick = (extent: [number, number], format?: (d: number) => string) =>
      (v: number) => {
        const orig = extent[0] + v * (extent[1] - extent[0])
        if (typeof format === "function") return format(orig)
        return Number.isInteger(orig) ? String(orig) : orig.toFixed(1)
      }
    const axes = isDual
      ? [
          {
            orient: "left" as const,
            label: series[0].label,
            tickFormat: formatAxisTick(extents[0], series[0].format),
          },
          {
            orient: "right" as const,
            label: series[1].label,
            tickFormat: formatAxisTick(extents[1], series[1].format),
          },
          { orient: "bottom" as const },
        ]
      : undefined
    const seriesColorMap = new Map<string, string>()
    series.forEach((s, i) => {
      seriesColorMap.set(s.label || `Series ${i + 1}`, seriesColors[i])
    })
    const lineStyle = mergeShapeStyle(
      buildXYLineBaseStyle({
        lineWidth: typeof rest.lineWidth === "number" ? rest.lineWidth : 2,
        resolveStroke: (d) =>
          seriesColorMap.get(String(d[MULTI_AXIS_SERIES_FIELD] ?? "")) || seriesColors[0],
        styleRules: rest.styleRules as StyleRule[] | undefined,
        ruleContext: makeMultiAxisRuleContext(
          rest.xAccessor as string | ((d: Datum) => unknown) | undefined,
          series,
        ),
      }),
      {
        stroke: typeof rest.stroke === "string" ? rest.stroke : undefined,
        strokeWidth: typeof rest.strokeWidth === "number" ? rest.strokeWidth : undefined,
        opacity: typeof rest.opacity === "number" ? rest.opacity : undefined,
      },
    )
    return {
      chartType: "line",
      data: unitized,
      xAccessor: rest.xAccessor || "x",
      yAccessor: MULTI_AXIS_UNITIZED_FIELD,
      groupAccessor: MULTI_AXIS_SERIES_FIELD,
      colorAccessor: MULTI_AXIS_SERIES_FIELD,
      ...(axes && { axes }),
      ...(isDual && { yExtent: [0, 1] as [number, number] }),
      ...common,
      // HOC defaults; `...common` last would otherwise drop them when omitted.
      curve: rest.curve || common.curve || "monotoneX",
      showLegend: common.showLegend ?? true,
      colorScheme: seriesColors,
      lineStyle,
    }
  },
}

export function waterfallFrameProps(common: Datum, rest: Datum) {
  const ruledAreaStyle = rest.styleRules
    ? composeStyleRules(
        undefined,
        rest.styleRules as StyleRule[],
        makeXYRuleContext(
          rest.xAccessor as string | ((d: Datum) => unknown) | undefined,
          rest.yAccessor as string | ((d: Datum) => unknown) | undefined,
        ),
      )
    : undefined
  const areaStyle = ruledAreaStyle
    ? (d: Datum) => {
        const ruled = ruledAreaStyle(d)
        const extra = typeof common.areaStyle === "function"
          ? common.areaStyle(d)
          : common.areaStyle
        return extra ? { ...ruled, ...extra } : ruled
      }
    : undefined
  return {
    chartType: "waterfall",
    initialValue: rest.initialValue,
    waterfallStyle: {
      positiveColor: rest.positiveColor,
      negativeColor: rest.negativeColor,
      connectorStroke: rest.connectorStroke,
      connectorWidth: rest.connectorWidth,
      gap: rest.gap,
      stroke: rest.stroke,
      strokeWidth: rest.strokeWidth,
      opacity: rest.opacity,
    },
    ...common,
    ...(areaStyle && { areaStyle }),
  }
}

export const waterfallChart: ChartConfig = {
  frameType: "xy",
  buildProps: (data, _colorBy, _colorScheme, common, rest) => {
    const rows = Array.isArray(data) ? data.filter((d): d is Datum => !!d && typeof d === "object") : []
    const xAcc = rest.xAccessor || "x"
    const readX = typeof xAcc === "function" ? xAcc as (d: Datum, i: number) => unknown : (d: Datum) => d[xAcc as string]
    const keys = rows.map((d, i) => readX(d, i))
    const needsIndex = keys.some(raw => {
      return !(typeof raw === "number" && Number.isFinite(raw)) && !(raw instanceof Date)
    })
    const plotData = needsIndex
      ? rows.map((d, i) => ({ ...d, __waterfallX: i, __waterfallTick: String(keys[i] ?? i) }))
      : rows
    return {
      data: plotData,
      xAccessor: needsIndex ? "__waterfallX" : xAcc,
      yAccessor: rest.yAccessor || "y",
      ...waterfallFrameProps(common, rest),
      ...(needsIndex && {
        axes: common.axes ?? [{
          orient: "bottom" as const,
          tickValues: plotData.map((_, index) => index),
        }],
        xFormat: indexedXFormatter(index => keys[index], rest.xFormat ?? common.xFormat),
      }),
    }
  },
}
