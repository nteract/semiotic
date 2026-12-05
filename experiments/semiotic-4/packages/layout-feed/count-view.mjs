import { createCountChart } from "./count.mjs"
import { createRectView, loadRectPresentation } from "./rect-view.mjs"

const compareCategory = (a, b) => a === b ? 0 : a === null ? -1 : b === null || a > b ? 1 : -1
const given = fields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

/**
 * Mount a histogram or heatmap backed by the same native owner used for
 * headless counts. The owner counts; the Rust rect presentation turns each
 * receipt into rectangles, ticks, colors and reader pages.
 */
export async function mountCountChart(container, request, options = {}) {
  // The view chooses a layout when the request states none, from the intent
  // or by its own default. The count owner takes neither member.
  const { categoryLayout, theme, styleRules, intent, ...source } = request
  if (categoryLayout !== undefined && !["stacked", "grouped"].includes(categoryLayout)) throw new TypeError("Unknown categoryLayout")
  const { chart, categoryField, xField, yField, valueField, aggregation, x, y } = source
  const { plot = { width: 440, height: 200 }, title, description } = options
  let frame
  const owner = await createCountChart(source, { source: options.source, animation: false, onInitialFrame: initial => { frame = initial } })
  let presentation, view, receipt
  try {
    if (![plot.width, plot.height].every(n => Number.isFinite(n) && n > 0)) throw new RangeError("Expected a positive plot width and height")
    presentation = await loadRectPresentation(options.viewSource)
    presentation.open(given({ chart, plot, title, description, theme, styleRules, categoryLayout, categoryField,
      xField, yField, valueField, aggregation, x, y, intent }), frame)
    frame = undefined
    const first = presentation.present()
    receipt = first.intent
    view = createRectView(container, { ...options, title: first.title, description: first.description,
      columns: first.columns, viewport: first.viewport,
      compareMarks: (a, b) => a.bin - b.bin || compareCategory(a.category, b.category),
      semantics: (offset, limit) => presentation.semantics(offset, limit),
      animation: options.animation === undefined ? request.animation : options.animation })
    view.present({ ...first, initial: true, sourceChanged: false })
    await view.animation?.ready
  } catch (error) { view?.dispose(); presentation?.dispose(); owner.dispose(); throw error }
  function apply(update, sourceChanged) {
    presentation.apply(update)
    view.present({ ...presentation.present(), sourceChanged })
    return update
  }
  return {
    animation: view.animation,
    semanticScene(offset, limit) {
      const reading = presentation.semantics(offset, limit)
      reading.evidence.presentation = view.readingPresentation
      return reading
    },
    get presentationError() { return view.presentationError },
    /** What the view did with the request's intent. Undefined without one. */
    intent: receipt,
    push(rows) { const update = owner.push(rows); return apply(update, update.work.offered > 0) },
    clear() { return apply(owner.clear(), true) },
    reset(rows) { return apply(owner.reset(rows), true) },
    ...(chart === "heatmap" && { setShowValues: view.setShowValues }),
    snapshot: owner.snapshot,
    dispose() { view.dispose(); presentation.dispose(); owner.dispose() }
  }
}
