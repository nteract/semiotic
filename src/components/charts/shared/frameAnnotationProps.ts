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
): { hasAnnotations: boolean; annotations: Datum[] | undefined } {
  if (hasOwnAnnotationKey(frameProps, "annotations")) {
    const frameAnnotations = frameProps!.annotations as Datum[] | undefined
    if (!Array.isArray(frameAnnotations) || frameAnnotations.length === 0) {
      return { hasAnnotations: true, annotations: frameAnnotations }
    }
    return {
      hasAnnotations: true,
      annotations: [...generatedBefore, ...frameAnnotations, ...generatedAfter],
    }
  }
  const userAnnotations = annotations ?? []
  const merged = [...generatedBefore, ...userAnnotations, ...generatedAfter]
  return merged.length > 0
    ? { hasAnnotations: true, annotations: merged }
    : { hasAnnotations: false, annotations: undefined }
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
