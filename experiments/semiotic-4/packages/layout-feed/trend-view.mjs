import { mountPlot } from "./author-view.mjs"
import { axis, fields } from "@semiotic-experiment/host-core/core/author-data.js"

const line = (points) => ({ shape: "path", points, stroke: "series", strokeWidth: 2, fill: "none" })
const text = (s) => typeof s === "string" && s.trim().length > 0

/** A compact trend and a full Plot read the same immutable observations.
 * The parent remains mounted. Returning never rebuilds its custom drawing. */
export function trendView(options) {
  fields(options, ["id", "label", "unit", "data", "note", "plot", "xLabel", "symbol"], "trend")
  const { id, label, unit, xLabel = "Time", symbol } = options
  const {
    data,
    note,
    plot = { width: 360, height: 180 }
  } = structuredClone({ data: options.data, note: options.note, plot: options.plot })
  if (
    ![id, label, unit, xLabel, note?.text, note?.id].every(text) ||
    !Array.isArray(data) ||
    data.length < 2 ||
    (symbol !== undefined && typeof symbol !== "function")
  )
    throw TypeError("Expected an identified trend, unit and note")
  const members = new Set()
  for (const [i, d] of data.entries()) {
    if (
      !text(d?.id) ||
      members.has(d.id) ||
      !Number.isFinite(d.x) ||
      !Number.isFinite(d.y) ||
      (i && d.x <= data[i - 1].x)
    )
      throw TypeError("Expected distinct sample IDs and increasing finite coordinates")
    members.add(d.id)
  }
  if (!members.has(note.id)) throw RangeError("Unknown trend note subject")
  const subject = data.find((d) => d.id === note.id)
  const description =
    label +
    " · " +
    data.length +
    " readings · " +
    note.text +
    " at " +
    subject.x +
    " · " +
    subject.y +
    " " +
    unit
  const glyph = (d, x, y, small) => {
    const annotated = d.id === note.id
    const r = (annotated ? 6 : 4) * (small ? 0.65 : 1)
    return symbol
      ? symbol(structuredClone(d), { x, y, annotated, small })
      : { shape: "point", x, y, radius: r, fill: annotated ? "caution" : "series", stroke: "surface" }
  }
  function mark({ x, y, width, height }) {
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
      throw RangeError("Invalid trend box")
    const scale = (key, size) =>
      axis(
        data.map((d) => d[key]),
        key,
        size,
        undefined,
        Math.min(5, size / 2)
      ).scale
    const sx = scale("x", width),
      sy = scale("y", height)
    const left = x - width / 2,
      top = y - height / 2
    const points = data.map((d) => [left + sx(d.x), top + sy(d.y)])
    return {
      drawing: [line(points), ...points.flatMap(([x, y], i) => glyph(data[i], x, y, true))],
      hitArea: { shape: "rect", x: left, y: top, width, height }
    }
  }
  function request() {
    return {
      data: structuredClone(data),
      plot: { ...plot },
      title: label,
      description,
      axes: { x: { label: xLabel }, y: { label: unit } },
      label: (d) => d.id + (d.id === note.id ? " · " + note.text : "") + " · " + unit,
      background: ({ rows }) => line(rows.map((r) => [r.x, r.y])),
      mark: (d, { x, y }) => ({
        drawing: glyph(d, x, y, false),
        hitArea: { shape: "point", x, y, radius: 10 }
      }),
      foreground({ rows, plot }) {
        const { x, y } = rows.find((r) => r.id === note.id)
        const left = x < plot.width / 2
        const to = Math.max(10, Math.min(plot.height - 10, y + (y < plot.height / 2 ? 26 : -26)))
        return [
          {
            ...line([
              [x, y],
              [x, to]
            ]),
            stroke: "muted",
            strokeWidth: 1
          },
          {
            shape: "text",
            x: x + (left ? 5 : -5),
            y: to,
            anchor: left ? "start" : "end",
            text: note.text,
            fill: "text"
          }
        ]
      }
    }
  }
  async function open(container, parent, settings) {
    const { generation, sourceRevision } = parent.state()
    const surface = parent.highlightSurface()
    const active = () => {
      if (!surface.element.isConnected) return false
      const now = parent.state()
      const mark = parent.contributorFrame().marks.find((m) => m.id === id)
      return (
        now.generation === generation &&
        now.sourceRevision === sourceRevision &&
        mark?.members.length === members.size &&
        mark.members.every((key) => members.has(key))
      )
    }
    if (!active()) throw Error("Trend does not match its parent contributors")
    const chart = await mountPlot(container, request(), settings)
    try {
      if (!active()) throw Error("Trend source changed during open")
      chart.select(note.id)
      chart.highlightSurface().focusMark(note.id)
    } catch (error) {
      chart.dispose()
      throw error
    }
    let closed = false
    return {
      chart,
      back() {
        if (closed) return false
        closed = true
        chart.dispose()
        if (!active()) return false
        surface.focusMark(id)
        return true
      }
    }
  }
  return { id, label: description, members: [...members], mark, request, open }
}
