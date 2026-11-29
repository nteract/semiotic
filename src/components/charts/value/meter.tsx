/**
 * BigNumber's meter: a thin bar under the value that shows how far the value
 * sits between a minimum and a maximum.
 */
import * as React from "react"

import type { DataState } from "../shared/dataState"
import { dataStateInkStyle } from "../shared/dataStateSurface"
import type { BigNumberMeter, BigNumberTarget } from "./types"

const DEFAULT_HEIGHT = 2
/** Share of the bar drawn in the danger color when the value is past the maximum. */
export const METER_OVER_CAP = 0.12
const OVER_CAP = `${METER_OVER_CAP * 100}%`
const DANGER = "var(--semiotic-danger, #dc2626)"

export interface ResolvedMeter {
  /** Filled share of the bar, 0 to 1. */
  fraction: number
  /** The value is past the maximum. */
  over: boolean
  dataState: DataState
  /** Bar thickness in px. */
  height: number
  /** Fill color, when the meter sets its own. */
  color?: string
  /** The meter in words, for the accessible sentence: "63% of 500". */
  text: string
}

interface UseMeterOptions {
  meter: boolean | BigNumberMeter | undefined
  target: BigNumberTarget | undefined
  value: number | null | undefined
  /** False in the modes that do not draw a meter. */
  enabled: boolean
  /** The focal value's formatter, used for the minimum and maximum in `text`. */
  formatter: (value: number) => string
  locale: string | undefined
}

/** The meter's minimum and maximum, or `null` when they do not make a range. */
function meterRange(
  meter: boolean | BigNumberMeter | undefined,
  target: BigNumberTarget | undefined
): { config: BigNumberMeter; min: number; max: number } | null {
  const config: BigNumberMeter = typeof meter === "object" && meter !== null ? meter : {}
  const max = config.max ?? target?.value
  const min = config.min ?? 0
  return typeof max === "number" && Number.isFinite(max) && Number.isFinite(min) && max > min
    ? { config, min, max }
    : null
}

/**
 * Resolve the `meter` prop against the value and target, with no React
 * state: the browser component and the server renderer both call it, so they
 * draw and describe the same bar. Returns `null` when the meter is off, the
 * mode does not draw one, the value is empty, or there is no usable maximum.
 */
export function resolveMeter(
  { meter, target, value, enabled, formatter, locale }: UseMeterOptions,
  percent: Intl.NumberFormat = new Intl.NumberFormat(locale ?? "en-US", {
    style: "percent",
    maximumFractionDigits: 0
  })
): ResolvedMeter | null {
  const range = enabled && meter ? meterRange(meter, target) : null
  if (!range) return null
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const { config, min, max } = range
  const ratio = (value - min) / (max - min)
  const height =
    typeof config.height === "number" &&
    Number.isFinite(config.height) &&
    config.height > 0
      ? config.height
      : DEFAULT_HEIGHT
  return {
    fraction: Math.min(1, Math.max(0, ratio)),
    over: value > max,
    dataState: config.dataState ?? "settled",
    height,
    ...(typeof config.color === "string" && config.color && { color: config.color }),
    text:
      min === 0
        ? `${percent.format(ratio)} of ${formatter(max)}`
        : `${percent.format(ratio)} of the range ${formatter(min)} to ${formatter(max)}`
  }
}

/**
 * {@link resolveMeter} for the component. A meter that was asked for but has
 * no usable maximum warns once in development.
 */
export function useMeter(options: UseMeterOptions): ResolvedMeter | null {
  const { meter, target, enabled, locale } = options
  const requested = enabled && Boolean(meter)
  const usable = meterRange(meter, target) !== null

  const warned = React.useRef(false)
  React.useEffect(() => {
    if (process.env.NODE_ENV === "production") return
    if (!requested || usable || warned.current) return
    warned.current = true
    console.warn(
      "BigNumber: `meter` needs a maximum greater than its minimum. Set `meter.max` or `target`. The meter is not drawn."
    )
  }, [requested, usable])

  const percent = React.useMemo(
    () =>
      new Intl.NumberFormat(locale ?? "en-US", {
        style: "percent",
        maximumFractionDigits: 0
      }),
    [locale]
  )
  return resolveMeter(options, percent)
}

/**
 * The bar itself. Decorative: the same reading is in the card's accessible
 * sentence, so the element is hidden from assistive technology.
 */
export function BigNumberMeterBar({
  meter,
  color,
  trackColor,
  reducedMotion
}: {
  meter: ResolvedMeter
  /** Fill color: the value's resolved color. */
  color: string
  trackColor: string
  reducedMotion: boolean
}): React.ReactElement {
  // The transition is added after mount. Server markup and the first client
  // render then match whatever the reader's motion preference is, so
  // hydration never leaves a transition behind for a reduced-motion reader.
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])
  return (
    <div
      className="semiotic-bignumber__meter"
      aria-hidden="true"
      data-meter-state={meter.dataState}
      data-meter-over={meter.over ? "true" : undefined}
      style={{
        position: "relative",
        alignSelf: "stretch",
        flex: "none",
        height: meter.height,
        marginTop: 8,
        borderRadius: meter.height / 2,
        background: trackColor,
        overflow: "hidden"
      }}
    >
      <div
        className="semiotic-bignumber__meter-fill"
        style={{
          width: `${Math.round(meter.fraction * 10000) / 100}%`,
          height: "100%",
          ...dataStateInkStyle(meter.dataState, color),
          transition:
            mounted && !reducedMotion ? "width 300ms ease-out" : undefined
        }}
      />
      {meter.over ? (
        <div
          className="semiotic-bignumber__meter-over"
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            width: OVER_CAP,
            background: DANGER
          }}
        />
      ) : null}
    </div>
  )
}
