import type { Datum } from "./datumTypes"

function hasOwnAnnotationKey(frame: Datum | undefined, key: string): boolean {
  return !!frame && Object.prototype.propertyIsEnumerable.call(frame, key)
}

/** True when `frameProps.annotations` supplies a non-empty override array. */
export function hasNonEmptyFrameAnnotations(frame: Datum | undefined): boolean {
  return (
    hasOwnAnnotationKey(frame, "annotations") &&
    Array.isArray(frame?.annotations) &&
    frame.annotations.length > 0
  )
}

/** Explicit clears also suppress chart-owned overlays rendered outside the frame. */
export function clearsFrameAnnotations(frame: Datum | undefined): boolean {
  return hasOwnAnnotationKey(frame, "annotations") && !hasNonEmptyFrameAnnotations(frame)
}

/**
 * Compose caller annotations with chart-generated annotations (direct labels,
 * forecast/anomaly overlays, regression trend lines, gauge chrome).
 *
 * A non-empty `frameProps.annotations` replaces top-level `annotations`
 * without erasing generated annotations. An explicit empty
 * `frameProps.annotations: []` (or non-array override) clears all annotations,
 * including generated ones.
 */
export function composeChartAnnotations(
  annotations: Datum[] | undefined,
  frameProps: Datum | undefined,
  generatedBefore: readonly Datum[] = [],
  generatedAfter: readonly Datum[] = [],
): { annotations?: Datum[] } {
  // Spread after frameProps. An absent key and an explicit clear are distinct.
  const override = hasOwnAnnotationKey(frameProps, "annotations")
  const user = override ? frameProps!.annotations as Datum[] | undefined : annotations
  if (override && (!Array.isArray(user) || !user.length)) return { annotations: user }
  if (!generatedBefore.length && !generatedAfter.length) {
    return user?.length ? { annotations: user } : {}
  }
  return { annotations: [...generatedBefore, ...(user ?? []), ...generatedAfter] }
}

/** Match the chart's final frame props, including an explicit false or empty array. */
export function withFrameAnnotationProps(
  props: Datum,
  frame: Datum | undefined,
  chartFirst: boolean,
  annotationsAlreadyComposed = false,
): Datum {
  if (!frame) return props
  let resolved = props
  for (const key of ["annotations", "autoPlaceAnnotations"]) {
    if (!hasOwnAnnotationKey(frame, key) || (chartFirst && props[key] != null)) continue
    if (key === "annotations" && annotationsAlreadyComposed && Array.isArray(props.annotations)) continue
    if (props[key] === frame[key]) continue
    if (resolved === props) resolved = { ...props }
    resolved[key] = frame[key]
  }
  return resolved
}
