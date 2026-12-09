import { framePlot } from "./chart-frame.mjs"

/** The space a network owner lays a hierarchy, a chord or an orbit out in. */
export const layoutSpace = Object.freeze({ width: 600, height: 400 })

const finite = value => Number.isFinite(value) && value > 0

/**
 * The plot a network mount draws in: the one its request states, a
 * sparkline's when its mode is that, or the owner's own layout space. `stated`
 * says the request chose it, so a sankey that was not told a size keeps the
 * one its layout found.
 */
export function networkPlot(shared, plot, usual = layoutSpace) {
  const stated = plot !== undefined || shared.mode !== undefined
  return { plot: framePlot(shared, plot, usual), stated }
}

/**
 * How a layout found in `space` is drawn in `plot`. With `"stretch"` each
 * axis is scaled to fill the plot, as a tree, a sankey and a treemap are
 * read along their axes. With `"contain"` both axes take the one scale that
 * fits and the layout is centred, so a circle stays a circle.
 *
 * The owner lays the network out as it always does; only the drawing is
 * placed. A plot of the layout's own size is drawn exactly as before.
 *
 * `point` is the radius the plot gives a point. A node's marker scales with
 * the layout but is not drawn smaller than that, and never larger than it
 * was, nor than a quarter of the plot's short side.
 */
export function networkFit(space, plot, how, point) {
  const short = Math.min(plot.width, plot.height)
  const same = !finite(space?.width) || !finite(space?.height) ||
    (space.width === plot.width && space.height === plot.height)
  if (same) return { identity: true, k: 1, sx: 1, sy: 1, x: v => v, y: v => v, length: v => v, marker: r => r,
    box: box => box, path: (Path, d) => new Path(d) }
  let sx = plot.width / space.width, sy = plot.height / space.height, dx = 0, dy = 0
  const k = Math.min(sx, sy)
  if (how === "contain") {
    sx = sy = k
    dx = (plot.width - space.width * k) / 2
    dy = (plot.height - space.height * k) / 2
  }
  const x = v => v * sx + dx, y = v => v * sy + dy
  return {
    identity: false, k, sx, sy, x, y,
    /** A length that keeps its proportion to the layout, such as a disk the layout packed. */
    length: v => Math.max(0, v * k),
    /** The radius a node's marker is drawn at. */
    marker: r => Math.max(0, Math.min(r, Math.max(r * k, point), short / 4)),
    box: ({ left, top, width, height }) => ({ left: x(left), top: y(top), width: Math.max(0, width * sx),
      height: Math.max(0, height * sy) }),
    /** An SVG path drawn in the plot. */
    path(Path, d) {
      const placed = new Path()
      placed.addPath(new Path(d), { a: sx, b: 0, c: 0, d: sy, e: dx, f: dy })
      return placed
    }
  }
}

/**
 * A reading page of a layout, with every shape placed where `fit` draws it
 * and the plot it is drawn in. A page of a layout drawn in its own space is
 * returned as it is.
 */
export function fitPage(page, fit, plot) {
  if (fit.identity) return page
  for (const row of page.table.rows) {
    const shape = row.shape
    if (!shape) continue
    if (shape.kind === "rect") {
      const box = fit.box({ left: shape.x, top: shape.y, width: shape.width, height: shape.height })
      row.shape = { ...shape, x: box.left, y: box.top, width: box.width, height: box.height }
    } else row.shape = { ...shape, x: fit.x(shape.x), y: fit.y(shape.y),
      ...(shape.radius !== undefined && { radius: fit.length(shape.radius) }) }
  }
  const evidence = page.evidence
  evidence.width = plot.width
  evidence.height = plot.height
  evidence.plot = { x: 0, y: 0, width: plot.width, height: plot.height }
  return page
}
