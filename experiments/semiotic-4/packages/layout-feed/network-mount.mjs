import { solvedFloor } from "./network-floor.mjs"
import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { relationshipReader, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { chartMembers, openChartFrame, openTogether } from "./chart-frame.mjs"

/**
 * Open what the tree, chord, sankey, circle pack and orbit mounts share: the
 * chart's frame, and the Rust owner that lays the network out.
 *
 * `config` is the owner's request without its data and `initial` holds the
 * data members the request named (`nodes`, `edges`, `data`). The owner
 * answers the request's intent itself, so the frame is not given it. `plot`
 * is the box the chart is drawn in, when the request stated one. `furnished`
 * says the chart has axes of its own, and `interaction` is what it took from
 * the request's `legend.interaction`.
 */
export async function openNetwork(chart, config, initial, shared, options, plot, furnished = false, interaction) {
  const { intent, ...look } = shared
  const given = Object.fromEntries(Object.entries(initial).filter(([, value]) => value !== undefined))
  const animated = options.animation
  const motionRoutes = chart === "chord" && !!animated || chart === "sankey" && !!animated?.flow
  const create = data => createNetworkChart({ ...config, ...data, ...(intent !== undefined && { intent }) },
    { source: options.source, nodeLabel: options.nodeLabel, motionRoutes })
  let [frame, owner] = await openTogether(openChartFrame(chart, look, options, { plot, furnished, interaction }), create(given))
  let members, motion, revision = 0, disposed = false
  let indexedRevision = -1, relationships
  // A hierarchy represents its leaves in the source namespace. Build only
  // on demand, from one admitted scene, without relying on traversal order.
  function contributorFrame() {
    active()
    const nodes = selectedNetworkScene(owner.snapshot())?.nodes ?? []
    const groups = new Map(nodes.map(({ id }) => [id, []]))
    const parents = new Map()
    for (const { id, parent } of nodes) if (parent != null) parents.set(id, parent)
    const branches = new Set(parents.values())
    for (const { id } of nodes) if (!branches.has(id)) {
      for (let key = id; key != null; key = parents.get(key)) groups.get(key).push(id)
    }
    return { sourceRevision: revision, marks: Array.from(groups, ([id, members]) => ({ id, members })) }
  }
  function active() { if (disposed) throw Error("Chart is disposed") }
  return {
    frame, active,
    /** The owner now laying the network out. A whole replacement swaps it. */
    get owner() { return owner },
    get revision() { return revision },
    /** Where the data stands, for `view.present` to announce. */
    get source() { return members?.source },
    /** Use the same admitted, directed records as the semantic readings.
     * A node follows every incident transfer, even when a ribbon bundles
     * opposing directions. Sankey strokes follow their own transfer. */
    transferFrame(drawn) {
      active()
      const { relationships } = this.place
      return { sourceRevision: revision, marks: drawn.map(({ id }) => {
        const row = relationships(id)
        return { id, members: row.kind === "link" ? [row.link.id] : row.links.map(link => link.id) }
      }) }
    },
    /** Where the plot sits in the chart's outer box, as a reading page states it. */
    get place() {
      if (indexedRevision !== revision) {
        relationships = relationshipReader(selectedNetworkScene(owner.snapshot()), config.kind, true)
        indexedRevision = revision
      }
      return { ...members?.place, relationships }
    },
    flow(context, look) { motion?.flow(context, look) },
    async prepareMotion(container, view, animation, perspective, drawing) {
      if (perspective !== undefined) {
        view.setFloor(solvedFloor(perspective, view.plotSize), true)
      }
      const spec = selectAnimation(options.animation, animation, frame.authored.styleRules)
      if (!spec) return
      const { sceneMotion } = await import("./scene-motion.mjs")
      const tracks = drawing && (await import("./network-motion.mjs")).networkMotion(chart,
        () => selectedNetworkScene(owner.snapshot()), drawing, spec)
      motion = await sceneMotion(container, spec, options.animationSource, () => [view.canvas], view.repaint, undefined, tracks)
    },
    get controller() { return motion?.controller },
    /** The layout supplies its drawing, the commits that change it and any extra controls. */
    handle(view, present, commits, extra = {}, stopMotion) {
      members = chartMembers(frame, view, () => revision, () => {
        active()
        present(owner.snapshot())
        motion?.commit(true, view.look)
      })
      // The first frame is drawn before the handle is made: a brush a request asked for runs along the axes that frame draws.
      present(owner.snapshot())
      motion?.commit(false, view.look)
      function setPerspective(given) {
        active()
        const next = solvedFloor(given, view.plotSize)
        motion?.capture()
        view.setFloor(next)
        motion?.commit(false, view.look)
        frame.observations.geometryChanged()
      }
      const read = extra.semanticScene
      if (read && chart !== "process") extra.semanticScene = (...args) => {
        const scene = read(...args)
        const floor = view.floor
        if (!floor) return scene
        return { ...scene, table: { ...scene.table, rows: scene.table.rows.map(row => ({ ...row, shape: floor.shape(row.shape) })) } }
      }
      return members.handle({
        ...(chart !== "process" && { setPerspective }),
        get animation() { return motion?.controller },
        get presentationError() { return motion?.controller.error ?? null },
        ...extra,
        ...(["tree", "circle-pack", "orbit"].includes(chart) && { contributorFrame }),
        /** What the layout did with the request's intent, when it had one. */
        get intent() { return owner.snapshot().intent },
        push(input) {
          const report = owner.push(input)
          if (!commits(input)) return report
          revision++
          members.changed()
          motion?.capture(true)
          present(report)
          motion?.commit(false, view.look)
          return report
        },
        /**
         * Replace the data whole: a new layout is opened on it, and the view,
         * its table and the reader's place in it are kept. Resolves with the
         * new report; a refused replacement rejects and leaves the chart as it was.
         */
        async reset(data) {
          active()
          const next = await create(data === undefined ? {} : { data })
          if (disposed) {
            next.dispose()
            throw Error("Chart is disposed")
          }
          const previous = owner
          owner = next
          previous.dispose()
          revision++
          members.changed(true)
          const report = owner.snapshot()
          const transition = ["tree", "chord", "sankey"].includes(chart)
          if (transition) motion?.capture(true)
          present(report)
          motion?.commit(!transition, view.look)
          return report
        },
        snapshot() { return owner.snapshot() },
        dispose() {
          if (disposed) return
          disposed = true
          stopMotion?.()
          motion?.dispose()
          view.dispose()
          owner.dispose()
          frame.dispose()
        }
      })
    },
    /** Release the frame and the owner when the view could not be built. */
    dispose() {
      disposed = true
      motion?.dispose()
      owner.dispose()
      frame.dispose()
    }
  }
}
