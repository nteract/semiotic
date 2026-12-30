import { checkLabels, depthColors } from "./network-labels.mjs"
import { relationshipReader, selectedNetworkScene } from "./readings.mjs"
import { measurePage, treemapLeafMeasure } from "./measures.mjs"
import { createNetworkChart } from "./index.mjs"
import { chartMembers, openChartFrame, openTogether, ruledRecords, splitFrameRequest } from "./chart-frame.mjs"
import { createRectView, loadRectAnimation } from "./rect-view.mjs"
import { fitPage, layoutSpace, networkFit, networkPlot } from "./network-fit.mjs"

const leafFill = "#267582"

function leaves(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  const parents = new Set(nodes.map(node => node.parent))
  return nodes.filter(node => !parents.has(node.id))
}

/** What a style rule asks of one leaf, as the rect view paints it. */
function ruled(style) {
  if (!style) return undefined
  const { stroke, strokeWidth, strokeOpacity, fillOpacity, opacity, dash } = style
  const fold = value => opacity === undefined ? value : opacity * (value ?? 1)
  const paint = { stroke, strokeWidth, strokeOpacity: fold(strokeOpacity), fillOpacity: fold(fillOpacity),
    tile: style.tile, tileOpacity: opacity, state: style.state,
    dash: dash?.join(" ") }
  return Object.values(paint).some(value => value !== undefined) ? paint : undefined
}

/**
 * Leaves of a hierarchy as rectangles sized by weight. The network owner
 * lays them out and answers the request's intent; the chart's frame resolves
 * its theme and style rules.
 */
export async function mountTreemap(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, data, tiling, goals, plot: stated, title = "Treemap", description, animation,
    nodeLabels = options.nodeLabel !== undefined, colorByDepth = false, ...unknown } = own
  checkLabels(nodeLabels, colorByDepth)
  if (Object.keys(unknown).length) throw TypeError("Unknown treemap option " + Object.keys(unknown)[0])
  const { intent, ...appearance } = shared
  const { plot } = networkPlot(shared, stated)
  let policy
  if (tiling !== undefined) {
    if (!tiling || typeof tiling !== "object" || Array.isArray(tiling) || "viewport" in tiling)
      throw TypeError("Treemap tiling takes its viewport from plot")
    if (plot.width > 4096 || plot.height > 4096) throw RangeError("Adaptive treemap plot exceeds 4096 CSS pixels")
    const dimension = side => Math.max(1, Math.round(side))
    policy = { ...tiling, viewport: { width: dimension(plot.width), height: dimension(plot.height) } }
  }
  function displayed(report) {
    if (report?.tilingReport) report.tilingReport.displayPlot = { ...plot }
    return report
  }
  const create = input => createNetworkChart({ kind: "treemap", ...input, ...(intent !== undefined && { intent }),
    ...(goals !== undefined && { goals }), ...(policy && { tiling: policy }) },
    { source: options.source, nodeLabel: options.nodeLabel })
  let [frame, owner] = await openTogether(openChartFrame("treemap", appearance, options, { plot }),
    create({ ...(nodes !== undefined && { nodes }), ...(data !== undefined && { data }) }))
  /** Where the layout of one report is drawn. A leaf's area keeps its share of the whole when each axis is stretched. */
  const fitOf = report => {
    const scene = selectedNetworkScene(report)
    const space = Number.isFinite(scene?.width) && Number.isFinite(scene?.height) ? { width: scene.width, height: scene.height } : layoutSpace
    return networkFit(space, plot, "stretch", 0)
  }
  let view, members
  let revision = 0, disposed = false
  const reading = { kind: "treemap", ...plot }
  function semantics(offset, limit) {
    const report = owner.snapshot()
    const page = fitPage(measurePage(report, reading, treemapLeafMeasure, revision, offset, limit), fitOf(report), plot)
    page.sourceGeneration = members.source.generation
    page.evidence.presentation = view.readingPresentation
    return page
  }
  let prior = new Set(), themed
  function contributorFrame() {
    active()
    return { sourceRevision: revision, marks: Array.from(prior, id => ({ id, members: [id] })) }
  }
  function present(report, flags = {}) {
    const drawn = leaves(report)
    const depth = colorByDepth && depthColors(selectedNetworkScene(report)?.nodes ?? [])
    const fit = fitOf(report)
    const relationships = relationshipReader(selectedNetworkScene(report), "treemap")
    const ids = drawn.map(node => node.id)
    const seen = new Set(ids)
    const source = report?.tilingReport?.sourceOrder.filter(id => seen.has(id))
    const indices = source && new Map(source.map((id, i) => [id, i]))
    const styled = indices ? [...drawn].sort((a, b) => indices.get(a.id) - indices.get(b.id)) : drawn
    const remove = [...prior].filter(id => !seen.has(id))
    prior = seen
    const placed = frame.place({ plot, series: [{ label: title, fill: leafFill }],
      records: ruledRecords(frame, () => styled.map(node => ({ id: node.id, value: node.value,
        category: node.parent ?? undefined, mark: "fill" }))) })
    const { look } = placed
    // The view is told the theme when it changes, and null when it is taken away.
    const theme = look.theme
    const changed = theme !== themed
    themed = theme
    view.present({ revision, remove, order: ids, ...flags, viewport: placed.viewport, chrome: placed.chrome || undefined,
      ...(changed && { theme }),
      upsert: drawn.map((node, index) => {
        const style = look.style(indices?.get(node.id) ?? index)
        const paint = ruled(style)
        const box = fit.box({ left: node.left, top: node.top, width: node.width, height: node.height })
        return { id: node.id, relationships, ...(indices && { sourceIndex: indices.get(node.id) }), x: box.left, y: box.top, width: box.width, height: box.height,
          fill: style?.fill ?? (depth ? depth(node.id, look) : look.series(0, leafFill)),
          ...(nodeLabels && { directLabel: node.label ?? node.id }), ...(paint && { paint }), value: node.value,
          cells: [node.label ?? node.id, node.value], label: (node.label ?? node.id) + " · " + node.value }
      }),
      summary: drawn.length + (drawn.length === 1 ? " leaf" : " leaves"),
      source: members.source })
  }
  function active() { if (disposed) throw Error("Chart is disposed") }
  try {
    await loadRectAnimation(policy ? false : { animation, ...options }.animation)
    view = createRectView(container, { title, description, animation, ...options, showValues: nodeLabels,
      ...(policy && { animation: false, partition: { right: plot.width * 582 / 600, bottom: plot.height * 382 / 400 } }), inline: frame.inline, reading: frame.reading,
      observations: frame.observations, contributors: contributorFrame,
      linkRow(mark) {
        return { cells: [...mark.cells], details: { relationships: mark.relationships(mark.id) } }
      },
      semantics, viewport: { ...plot, plot: { x: 0, y: 0, ...plot } }, columns: ["Node", "Leaf weight"] })
    members = chartMembers(frame, view, () => revision, () => {
      active()
      present(owner.snapshot(), { sourceChanged: false })
    })
    present(owner.snapshot(), { initial: true })
    await view.animation?.ready
    return members.handle({
      /** What the layout did with the request's intent, when it had one. */
      get intent() { return owner.snapshot().intent },
      get animation() { return view.animation },
      get presentationError() { return view.presentationError },
      semanticScene: semantics, contributorFrame,
      push(input) {
        const report = owner.push(input)
        if (Array.isArray(input) && !input.length) view.present({ revision, sourceChanged: false })
        else {
          view.retainContributors()
          revision++
          members.changed()
          present(report)
        }
        return displayed(report)
      },
      /**
       * Replace the data whole: a new layout is opened on it, and the view,
       * its table and the reader's place in it are kept. Resolves with the
       * new report; a refused replacement rejects and leaves the chart as it was.
       */
      async reset(input) {
        active()
        const next = await create(input === undefined ? {} : { data: input })
        if (disposed) {
          next.dispose()
          throw Error("Chart is disposed")
        }
        view.retainContributors()
        const previous = owner
        owner = next
        previous.dispose()
        revision++
        members.changed(true)
        const report = owner.snapshot()
        present(report)
        return displayed(report)
      },
      snapshot() { return displayed(owner.snapshot()) },
      dispose() {
        if (disposed) return
        disposed = true
        view.dispose()
        owner.dispose()
        frame.dispose()
      }
    })
  } catch (error) {
    disposed = true
    view?.dispose()
    owner.dispose()
    frame.dispose()
    throw error
  }
}
