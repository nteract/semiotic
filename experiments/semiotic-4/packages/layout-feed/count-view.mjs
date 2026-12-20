import { plainJson } from "./dist/theme.js"
import { createCountChart } from "./count.mjs"
import { rectFurniture, rectMembers, rectObservations, rectSetting, sparklineBox } from "./rect-members.mjs"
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
  const { categoryLayout, theme, styleRules, intent, legend, axes, labels, mode, inline, ...source } = request
  if (categoryLayout !== undefined && !["stacked", "grouped"].includes(categoryLayout)) throw new TypeError("Unknown categoryLayout")
  const setting = rectSetting({ mode, inline, axes, legend }, options)
  const furniture = rectFurniture({ axes: setting.axes, legend: setting.legend, labels })
  const observations = rectObservations(options)
  const { chart, categoryField, xField, yField, valueField, aggregation, x, y } = source
  const { plot = setting.sparkline ? { ...sparklineBox } : { width: 440, height: 200 }, title, description } = options
  let frame
  const owner = await createCountChart(source, { source: options.source, animation: false, onInitialFrame: initial => { frame = initial } })
  let presentation, view, receipt, members
  // The revision of the data the view last drew.
  let revision = 0
  try {
    if (![plot.width, plot.height].every(n => Number.isFinite(n) && n > 0)) throw new RangeError("Expected a positive plot width and height")
    presentation = await loadRectPresentation(options.viewSource)
    presentation.open(given({ chart, plot, title, description, theme, styleRules, categoryLayout, categoryField,
      xField, yField, valueField, aggregation, x, y, intent }), frame, furniture)
    frame = undefined
    const first = presentation.present()
    const operation = aggregation ?? (valueField === undefined ? "count" : "sum")
    const fields = first.columns.slice(0, operation === "count" ? -1 : -2)
    receipt = first.intent
    revision = first.revision
    view = createRectView(container, { ...options, inline: setting.inline, reading: setting.reading, observations,
      title: first.title, description: first.description,
      columns: first.columns, viewport: first.viewport,
      compareMarks: (a, b) => a.bin - b.bin || compareCategory(a.category, b.category),
      semantics: (offset, limit) => presentation.semantics(offset, limit),
      contributors: source.idField ? owner.contributorFrame : undefined,
      linkRow(mark) {
        const labels = mark.cells.slice(0, fields.length)
        const dimensions = fields.map((field, i) => ({ field, label: labels[i] }))
        return { cells: [labels.join(" · "), mark.value],
          details: { bin: { dimensions, count: mark.count, aggregation: operation } } }
      },
      animation: options.animation === undefined ? request.animation : options.animation })
    members = rectMembers(view, observations, () => revision, (look, rules) => {
      // A refused look throws here and leaves the one in force.
      const report = presentation.restyle(plainJson({ theme: look, styleRules: rules }))
      view.present({ ...presentation.present(), sourceChanged: false })
      return report.diagnostics
    }, setting)
    view.present({ ...first, initial: true, sourceChanged: false, source: members.source })
    await view.animation?.ready
  } catch (error) { view?.dispose(); presentation?.dispose(); owner.dispose(); observations.dispose(); throw error }
  function apply(update, sourceChanged, whole = false) {
    presentation.apply(update)
    const packet = presentation.present()
    revision = packet.revision
    // Even an empty push advances the revision a callout cites.
    members.changed(whole)
    view.present({ ...packet, sourceChanged, source: members.source })
    return update
  }
  return members.handle({
    animation: view.animation,
    semanticScene(offset, limit) {
      const reading = presentation.semantics(offset, limit)
      reading.sourceGeneration = members.source.generation
      reading.evidence.presentation = view.readingPresentation
      return reading
    },
    get presentationError() { return view.presentationError },
    /** What the view did with the request's intent. Undefined without one. */
    intent: receipt,
    push(rows) {
      view.retainContributors()
      const update = owner.push(rows)
      return apply(update, update.work.offered > 0)
    },
    clear() { view.retainContributors(); return apply(owner.clear(), true, true) },
    reset(rows) { view.retainContributors(); return apply(owner.reset(rows), true, true) },
    ...(chart === "heatmap" && { setShowValues: view.setShowValues }),
    snapshot: owner.snapshot,
    observationPage: owner.observationPage,
    contributorFrame: owner.contributorFrame,
    binTrace: owner.binTrace,
    dispose() { view.dispose(); presentation.dispose(); owner.dispose(); observations.dispose() }
  })
}
