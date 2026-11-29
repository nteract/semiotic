import { renderToStaticMarkup } from "react-dom/server"

import type { Datum } from "../charts/shared/datumTypes"
import {
  buildFormatter,
  decorate,
  formatSignedDelta,
} from "../charts/value/formatting"
import { resolveThreshold } from "../charts/value/thresholdSparkline"
import { decimalSeparator, findFraction } from "../charts/value/fractionText"
import { METER_OVER_CAP, resolveMeter } from "../charts/value/meter"
import { BIG_NUMBER_SIZES } from "../charts/shared/chartSizeDefaultsValue"
import type { DataState } from "../charts/shared/dataState"
import type {
  BigNumberFormat,
  BigNumberLevel,
  BigNumberMeter,
  BigNumberMode,
  BigNumberTarget,
  BigNumberThreshold,
} from "../charts/value/types"
import { buildEvidence, type EvidenceSink } from "./renderEvidence"
import { resolveTheme, themeMediaCSS, type ThemeInput } from "./themeResolver"
import { finiteDimension } from "./svgSizing"

interface ValueModeDefaults {
  width: number
  height: number
  padding: number
  labelSize: number
  captionSize: number
  valueSize: number
  detailSize: number
  align: "start" | "center" | "end"
  border: boolean
  showHeader: boolean
  showDetail: boolean
}

const VALUE_MODE_DEFAULTS: Record<BigNumberMode, ValueModeDefaults> = {
  tile: {
    ...BIG_NUMBER_SIZES.tile,
    padding: 16,
    labelSize: 13,
    captionSize: 11,
    valueSize: 40,
    detailSize: 13,
    align: "start",
    border: true,
    showHeader: true,
    showDetail: true,
  },
  presentation: {
    ...BIG_NUMBER_SIZES.presentation,
    padding: 32,
    labelSize: 18,
    captionSize: 14,
    valueSize: 96,
    detailSize: 18,
    align: "center",
    border: true,
    showHeader: true,
    showDetail: true,
  },
  inline: {
    width: 240,
    height: 64,
    padding: 8,
    labelSize: 0,
    captionSize: 0,
    valueSize: 28,
    detailSize: 13,
    align: "start",
    border: false,
    showHeader: false,
    showDetail: true,
  },
  thumbnail: {
    ...BIG_NUMBER_SIZES.thumbnail,
    padding: 6,
    labelSize: 0,
    captionSize: 0,
    valueSize: 22,
    detailSize: 0,
    align: "center",
    border: false,
    showHeader: false,
    showDetail: false,
  },
}

function thresholdColor(
  level: BigNumberLevel,
  explicit: string | undefined,
  theme: ReturnType<typeof resolveTheme>,
): string {
  if (explicit) return explicit
  if (level === "success") return theme.colors.success ?? "#2ca02c"
  if (level === "warning") return theme.colors.warning ?? "#b26a00"
  if (level === "danger") return theme.colors.danger ?? "#d62728"
  if (level === "info") return theme.colors.info ?? theme.colors.primary
  return theme.colors.text
}

function comparisonDetail(
  props: Datum,
  value: number,
  formatter: (value: number) => string,
): string | undefined {
  const comparison =
    props.comparison && typeof props.comparison === "object"
      ? (props.comparison as Record<string, unknown>)
      : undefined
  const comparisonValue =
    comparison && typeof comparison.value === "number" &&
      Number.isFinite(comparison.value)
      ? comparison.value
      : undefined
  const explicitDelta =
    typeof props.delta === "number" && Number.isFinite(props.delta)
      ? props.delta
      : undefined
  const delta = explicitDelta ?? (
    comparisonValue === undefined ? undefined : value - comparisonValue
  )
  if (delta === undefined) return undefined
  const formatted = formatSignedDelta(delta, formatter)
  const label =
    comparison && typeof comparison.label === "string"
      ? ` ${comparison.label}`
      : ""
  return `${formatted}${label}`
}

function targetDetail(
  props: Datum,
  value: number,
  formatter: (value: number) => string,
): string | undefined {
  const target =
    props.target && typeof props.target === "object"
      ? (props.target as Record<string, unknown>)
      : undefined
  if (
    !target ||
    typeof target.value !== "number" ||
    !Number.isFinite(target.value)
  ) {
    return undefined
  }
  const label = typeof target.label === "string" ? ` ${target.label}` : ""
  if (target.value === 0) return `target ${formatter(target.value)}${label}`
  const percent = new Intl.NumberFormat(
    typeof props.locale === "string" ? props.locale : "en-US",
    { style: "percent", maximumFractionDigits: 0 },
  ).format(value / target.value)
  return `${percent} of ${formatter(target.value)}${label}`
}

/** How a meter's fill is drawn for its data state: pending is the color at half strength. */
function meterInk(
  dataState: DataState,
  color: string,
): { color: string; opacity: number | undefined } {
  return { color, opacity: dataState === "pending" ? 0.5 : undefined }
}

export function renderBigNumberToStaticSVG(
  props: Datum,
  sink?: EvidenceSink,
): string {
  const mode: BigNumberMode =
    props.mode === "presentation" ||
    props.mode === "inline" ||
    props.mode === "thumbnail"
      ? (props.mode as BigNumberMode)
      : "tile"
  const defaults = VALUE_MODE_DEFAULTS[mode]
  const width = finiteDimension(props.width, defaults.width)
  const height = finiteDimension(props.height, defaults.height)
  const padding =
    typeof props.padding === "number" && Number.isFinite(props.padding)
      ? Math.max(0, props.padding)
      : defaults.padding
  const align =
    props.align === "center" || props.align === "end" || props.align === "start"
      ? props.align
      : defaults.align
  const textAnchor = align === "center" ? "middle" : align === "end" ? "end" : "start"
  const x = align === "center" ? width / 2 : align === "end" ? width - padding : padding
  const theme = resolveTheme(props.theme as ThemeInput)
  const value = typeof props.value === "number" && Number.isFinite(props.value)
    ? props.value
    : undefined
  const format =
    typeof props.format === "string" || typeof props.format === "function"
      ? (props.format as BigNumberFormat)
      : "number"
  const formatter = buildFormatter(format, {
    locale: typeof props.locale === "string" ? props.locale : undefined,
    currency: typeof props.currency === "string" ? props.currency : undefined,
    precision: typeof props.precision === "number" ? props.precision : undefined,
  })
  const prefix = typeof props.prefix === "string" ? props.prefix : undefined
  const suffix = typeof props.suffix === "string" ? props.suffix : undefined
  const locale = typeof props.locale === "string" ? props.locale : undefined
  const formattedValue = value === undefined
    ? "No value"
    : decorate(formatter(value), prefix, suffix)
  // `fraction="muted"`: the decimal part, found on the formatted number
  // itself (never in the prefix or suffix), drawn in the secondary color.
  const lead = prefix?.length ?? 0
  const mutedFraction = value !== undefined && props.fraction === "muted"
    ? findFraction(
      formattedValue.slice(lead, formattedValue.length - (suffix?.length ?? 0)),
      decimalSeparator(locale),
    )
    : null
  const matched = value === undefined
    ? undefined
    : resolveThreshold(value, props.thresholds as BigNumberThreshold[] | undefined)
  const level = matched?.level ?? "neutral"
  const valueColor =
    typeof props.color === "string"
      ? props.color
      : thresholdColor(level, matched?.color, theme)
  const label = typeof props.label === "string" ? props.label : undefined
  const caption = typeof props.caption === "string" ? props.caption : undefined
  const unit = typeof props.unit === "string" ? props.unit : undefined
  const comparison = value === undefined
    ? undefined
    : comparisonDetail(props, value, formatter)
  const target = value === undefined
    ? undefined
    : targetDetail(props, value, formatter)
  // The meter and the bottom label row are drawn where the browser component
  // draws them: under the value, in the modes with room for them.
  const meter = resolveMeter({
    meter: props.meter as boolean | BigNumberMeter | undefined,
    target: props.target as BigNumberTarget | undefined,
    value,
    enabled: mode === "tile" || mode === "presentation",
    formatter,
    locale,
  })
  const labelBelow = props.labelPosition === "bottom"
  // The meter speaks only when no target does.
  const details = [comparison, target ?? meter?.text, matched?.label].filter(Boolean).join(" · ")
  const accessibleName =
    (typeof props.description === "string" && props.description) ||
    [label, formattedValue, unit, details].filter(Boolean).join(", ")
  const surface =
    typeof props.background === "string"
      ? props.background
      : (theme.colors.surface ?? theme.colors.background)
  const border =
    typeof props.borderColor === "string" ? props.borderColor : theme.colors.border
  const labelY = padding + defaults.labelSize
  const captionY = labelY + defaults.captionSize + 4
  const hasHeader = defaults.showHeader && Boolean(label || caption)
  const headerBottom = hasHeader && !labelBelow
    ? caption ? captionY + 10 : labelY + 14
      : padding
  const meterRoom = meter ? 8 + meter.height : 0
  const bottomRowRoom = hasHeader && labelBelow ? 8 + defaults.labelSize : 0
  const valueY = mode === "presentation"
    ? height / 2 + defaults.valueSize * 0.32
    : mode === "thumbnail"
      ? height / 2 + defaults.valueSize * 0.34
      : Math.min(
        height - padding - (details ? 26 : 4) - meterRoom - bottomRowRoom,
        headerBottom + defaults.valueSize,
      )
  const meterY = valueY + 8
  const meterWidth = Math.max(0, width - padding * 2)
  const bottomRowY = valueY + meterRoom + 8 + defaults.labelSize
  const detailY = valueY + meterRoom + bottomRowRoom + defaults.detailSize + 10
  const meterFill = meter
    ? meterInk(meter.dataState, meter.color ?? (value === undefined ? theme.colors.textSecondary : valueColor))
    : null
  const unitX = x + (
    textAnchor === "start"
      ? Math.max(defaults.valueSize, formattedValue.length * defaults.valueSize * 0.55)
      : 0
  )

  const themeScope = String(props._idPrefix ?? "bignumber").replace(
    /[^A-Za-z0-9_-]/g,
    "_"
  )
  const mediaCSS = themeMediaCSS(theme, `[data-semiotic-auto="${themeScope}"]`)
  const svg = renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={accessibleName}
      data-semiotic-component="BigNumber"
      data-semiotic-auto={mediaCSS ? themeScope : undefined}
    >
      {mediaCSS && <style>{mediaCSS}</style>}
      <title>{label ?? formattedValue}</title>
      {typeof props.description === "string" && (
        <desc>{props.description}</desc>
      )}
      <rect
        x={defaults.border ? 0.5 : 0}
        y={defaults.border ? 0.5 : 0}
        width={defaults.border ? width - 1 : width}
        height={defaults.border ? height - 1 : height}
        rx={defaults.border ? 8 : 0}
        fill={surface}
        stroke={defaults.border ? border : "none"}
      />
      {defaults.showHeader && label && (
        <text
          x={labelBelow ? padding : x}
          y={labelBelow ? bottomRowY : labelY}
          textAnchor={labelBelow ? "start" : textAnchor}
          fontFamily={theme.typography.fontFamily}
          fontSize={defaults.labelSize}
          fontWeight={600}
          fill={theme.colors.text}
        >
          {label}
        </text>
      )}
      {defaults.showHeader && caption && (
        <text
          x={labelBelow ? width - padding : x}
          y={labelBelow ? bottomRowY : captionY}
          textAnchor={labelBelow ? "end" : textAnchor}
          fontFamily={theme.typography.fontFamily}
          fontSize={defaults.captionSize}
          fill={theme.colors.textSecondary}
        >
          {caption}
        </text>
      )}
      <text
        x={x}
        y={valueY}
        textAnchor={textAnchor}
        fontFamily={theme.typography.fontFamily}
        fontSize={defaults.valueSize}
        fontWeight={600}
        fontVariant="tabular-nums"
        fill={value === undefined ? theme.colors.textSecondary : valueColor}
        data-mark-type="value"
      >
        {mutedFraction ? (
          <>
            {formattedValue.slice(0, lead + mutedFraction.start)}
            <tspan fill={theme.colors.textSecondary} data-part="fraction">
              {formattedValue.slice(lead + mutedFraction.start, lead + mutedFraction.end)}
            </tspan>
            {formattedValue.slice(lead + mutedFraction.end)}
          </>
        ) : formattedValue}
      </text>
      {meter && meterFill && (
        <g data-part="meter" data-meter-state={meter.dataState} aria-hidden="true">
          <rect
            x={padding}
            y={meterY}
            width={meterWidth}
            height={meter.height}
            rx={meter.height / 2}
            fill={border}
          />
          {meter.dataState === "projected" ? (
            // 4 px dashes, as the browser draws a projected meter.
            <line
              x1={padding}
              x2={padding + meterWidth * meter.fraction}
              y1={meterY + meter.height / 2}
              y2={meterY + meter.height / 2}
              stroke={meterFill.color}
              strokeWidth={meter.height}
              strokeDasharray="4 4"
            />
          ) : (
            <rect
              x={padding}
              y={meterY}
              width={meterWidth * meter.fraction}
              height={meter.height}
              rx={meter.height / 2}
              fill={meterFill.color}
              fillOpacity={meterFill.opacity}
            />
          )}
          {meter.over && (
            <rect
              x={padding + meterWidth * (1 - METER_OVER_CAP)}
              y={meterY}
              width={meterWidth * METER_OVER_CAP}
              height={meter.height}
              fill={theme.colors.danger ?? "#dc2626"}
              data-part="meter-over"
            />
          )}
        </g>
      )}
      {unit && value !== undefined && textAnchor === "start" && (
        <text
          x={unitX + 6}
          y={valueY}
          textAnchor="start"
          fontFamily={theme.typography.fontFamily}
          fontSize={Math.max(11, Math.round(defaults.valueSize * 0.32))}
          fontWeight={500}
          fill={theme.colors.textSecondary}
        >
          {unit}
        </text>
      )}
      {defaults.showDetail && details && (
        <text
          x={x}
          y={Math.min(height - padding, detailY)}
          textAnchor={textAnchor}
          fontFamily={theme.typography.fontFamily}
          fontSize={defaults.detailSize}
          fill={theme.colors.textSecondary}
        >
          {details}
        </text>
      )}
    </svg>,
  )

  if (sink) {
    sink.evidence = buildEvidence({
      frameType: "value",
      width,
      height,
      marks: value === undefined ? [] : [{ type: "value" }],
      title: label,
      description: accessibleName,
    })
  }
  return svg
}

export const VALUE_RENDERERS = {
  BigNumber: renderBigNumberToStaticSVG,
} as const

export type ValueChartName = keyof typeof VALUE_RENDERERS

export function renderValueChart(
  component: ValueChartName,
  props: Datum,
  sink?: EvidenceSink,
): string {
  return VALUE_RENDERERS[component](props, sink)
}
