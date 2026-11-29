import { RESOLVED_X_FIELD, RESOLVED_Y_FIELD } from "./lineChartData"
import type { Accessor, Datum } from "./datumTypes"
import type { ForecastConfig, SegmentType } from "./statisticalOverlays"
import { forecastModel } from "./forecastModel"
import { regressionNumber, regressionPoints } from "./leastSquaresRegression"

export const SEGMENT_FIELD = "__forecastSegment" as const

export function isPrecomputedMode(config: ForecastConfig): boolean {
  return !!(
    config.isTraining ||
    config.isForecast ||
    config.isAnomaly ||
    config.upperBounds ||
    config.lowerBounds
  )
}

export function groupForecastRows(
  data: Datum[],
  readGroup: (row: Datum) => unknown
) {
  const groups = new Map<unknown, Datum[]>()
  for (const row of data) {
    const key = readGroup(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

export function readForecastFlag(
  row: Datum,
  accessor?: ForecastConfig["isForecast"]
): boolean {
  return typeof accessor === "function"
    ? accessor(row)
    : !!(accessor && row[accessor])
}

export function tagPrecomputedRows(
  data: Datum[],
  config: ForecastConfig
): Datum[] {
  const tagged: Datum[] = data.map((row) => {
    const segment: SegmentType = readForecastFlag(row, config.isForecast)
      ? "forecast"
      : readForecastFlag(row, config.isTraining)
        ? "training"
        : "observed"
    return { ...row, [SEGMENT_FIELD]: segment }
  })

  // Adjacent segments share endpoints. buildForecast partitions series first.
  const processedData: Datum[] = []
  for (let i = 0; i < tagged.length; i++) {
    processedData.push(tagged[i])
    if (
      i < tagged.length - 1 &&
      tagged[i][SEGMENT_FIELD] !== tagged[i + 1][SEGMENT_FIELD]
    ) {
      // Bridge in both directions so neither segment has a gap
      processedData.push({
        ...tagged[i + 1],
        [SEGMENT_FIELD]: tagged[i][SEGMENT_FIELD]
      })
      processedData.push({
        ...tagged[i],
        [SEGMENT_FIELD]: tagged[i + 1][SEGMENT_FIELD]
      })
    }
  }

  // Collect training-base copies AFTER boundary duplication so the solid
  // underline includes bridge points and covers the same x-extent as the
  // dashed training segment.
  if (!config.trainUnderline) return processedData
  const underlines = processedData
    .filter((d) => d[SEGMENT_FIELD] === "training")
    .map((d) => ({ ...d, [SEGMENT_FIELD]: "training-base" }))
  return [...underlines, ...processedData]
}

/** Fit one authored series and retain its coordinate types and parent metadata. */
export function projectLineForecast(
  data: Datum[],
  xAccessor: string,
  yAccessor: string,
  config: ForecastConfig
) {
  const { steps = 10 } = config
  const trainEnd = regressionNumber(config.trainEnd)
  if (trainEnd === null) return null
  // Split data into training and observed
  let lastX = -Infinity
  let dateX = false
  const training: Datum[] = []
  const observed: Datum[] = []

  for (const d of [...data].sort(
    (a, b) =>
      (regressionNumber(a[xAccessor]) ?? Infinity) -
      (regressionNumber(b[xAccessor]) ?? Infinity)
  )) {
    const rawX = d[xAccessor]
    const xVal = regressionNumber(rawX)
    if (rawX instanceof Date) dateX = true
    if (xVal !== null && xVal > lastX) lastX = xVal
    if (xVal !== null && xVal <= trainEnd) {
      training.push({ ...d, [SEGMENT_FIELD]: "training" as SegmentType })
    } else {
      observed.push({ ...d, [SEGMENT_FIELD]: "observed" as SegmentType })
    }
  }

  const points = regressionPoints(
    training.map((d) => [d[xAccessor], d[yAccessor]])
  )
  const model =
    Number.isInteger(steps) && steps > 0 ? forecastModel(points, config) : null
  const lastTraining = training[training.length - 1]
  const lastAuthored = observed[observed.length - 1] ?? lastTraining
  const forecastPoints: Datum[] = (model?.forecast(steps, lastX) ?? [])
    .map(({ x, y, upper, lower }) => ({
      ...lastAuthored,
      [xAccessor]: dateX ? new Date(x) : x,
      [yAccessor]: y,
      [SEGMENT_FIELD]: "forecast",
      __forecastUpper: upper,
      __forecastLower: lower
    }))
  // Each adjacent segment shares the preceding endpoint.
  if (lastTraining && observed.length)
    training.push({ ...lastTraining, [SEGMENT_FIELD]: "observed" })
  if (forecastPoints.length)
    observed.push({ ...lastAuthored, [SEGMENT_FIELD]: "forecast" })
  return { processedData: training.concat(observed, forecastPoints), forecastPoints }
}

/** Materialize callback coordinates once so synthetic forecast rows can use the same keys. */
export function bakeLineAccessors(
  data: Datum[],
  xAccessor: Accessor<unknown>,
  yAccessor: Accessor<unknown>
) {
  const xKey = typeof xAccessor === "string" ? xAccessor : RESOLVED_X_FIELD
  const yKey = typeof yAccessor === "string" ? yAccessor : RESOLVED_Y_FIELD
  const rows = typeof xAccessor === "function" || typeof yAccessor === "function"
    ? data.map(d => ({
        ...d,
        ...(typeof xAccessor === "function" && { [xKey]: xAccessor(d) }),
        ...(typeof yAccessor === "function" && { [yKey]: yAccessor(d) })
      }))
    : data
  return { rows, xKey, yKey }
}
