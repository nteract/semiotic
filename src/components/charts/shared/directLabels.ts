import { resolveRawAccessor } from "../../stream/accessorUtils"
import type { Datum } from "./datumTypes"

export interface DirectLabelRequest {
  position: "start" | "end"
  fontSize: number
  colorBy: string | ((d: Datum) => unknown)
  color: (label: string) => string
}

/** Select semantic endpoints by x, across gaps/forecast segments, before projection. */
export function directLabelAnnotations(
  rows: readonly Datum[],
  request: DirectLabelRequest,
  xAccessor: string | ((d: Datum) => unknown) = "x",
  yAccessor: string | ((d: Datum) => unknown) = "y"
): Datum[] {
  const x = resolveRawAccessor(xAccessor, "")
  const y = resolveRawAccessor(yAccessor, "")
  const color = resolveRawAccessor(request.colorBy, "")
  const endpoints = new Map<string, Datum>()
  for (const row of rows) {
    const raw = color(row) ?? (row.parentLine && color(row.parentLine))
    const label = String(raw ?? "")
    if (!label) continue
    const previous = endpoints.get(label)
    if (previous) {
      const currentX = Number(x(row))
      const previousX = Number(x(previous))
      if (!(request.position === "end" ? currentX > previousX : currentX < previousX)) continue
    }
    endpoints.set(label, row)
  }
  return [...endpoints].map(([label, row]) => {
    const px = x(row)
    const py = y(row)
    return {
      type: "text",
      label,
      [typeof xAccessor === "string" ? xAccessor : "x"]: px,
      [typeof yAccessor === "string" ? yAccessor : "y"]: py,
      x: px,
      y: py,
      _directLabel: { id: label, position: request.position },
      color: request.color(label),
      fontSize: request.fontSize
    }
  })
}

export function expandDirectLabelRequests(
  annotations: readonly Datum[],
  rows: readonly Datum[] = [],
  xAccessor?: string,
  yAccessor?: string
): Datum[] {
  return annotations.flatMap((annotation) =>
    annotation._directLabelRequest
      ? directLabelAnnotations(
          rows,
          annotation._directLabelRequest as DirectLabelRequest,
          xAccessor,
          yAccessor
        )
      : [annotation]
  )
}

/** Included in the root SVG description so role=img cannot hide fallback identity. */
export function directLabelDescription(
  annotations: readonly Datum[] = []
): string {
  const labels = annotations.filter((a) => a._directLabel)
  return labels.length
    ? ` Series endpoints: ${labels.map((a) => `${a.label}: x ${String(a.x)}, y ${String(a.y)}`).join("; ")}.`
    : ""
}
