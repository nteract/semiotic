import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { checkResizeWrites, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [staticHost, feeds] = process.argv.slice(2)
assert.ok(
  staticHost && feeds,
  "Expected installed static-host and chart-feeds tarballs"
)
const hostName = "@semiotic-experiment/static-host"
const api = hostName + "/frame-annotations"
const feedName = "@semiotic-experiment/chart-feeds"
const inputs = ["families", "flows"].flatMap((file) =>
  JSON.parse(readFileSync("fixtures/network-author/" + file + ".json")).map(
    (row) => row.input
  )
)
const circular = inputs.find((input) => input.kind === "circular")
inputs.push({ ...circular, routing: { ...circular.routing, maxFullLinks: 0 } })
const recipe = JSON.parse(readFileSync("fixtures/physics/review.json"))[0]
  .source

await withPackedBrowser(
  staticHost,
  async ({ page }) => {
    const assertDeferredPaint = await checkResizeWrites(page)
    const result = await page.evaluate(
      async ({ api, hostName, feedName, inputs, recipe }) => {
        const {
          networkAnnotationFrame,
          physicsAnnotationFrame,
          physicsMotionRequest,
          annotateMark,
          mountAnnotationLayer
        } = await import(api)
        const { composeMarks, createNetworkChart, createPhysicsChart } = await import(
          feedName
        )
        const ns = "http://www.w3.org/2000/svg"
        const plot = document.createElementNS(ns, "svg")
        document.body.append(plot)
        const size = (width, height) => {
          plot.setAttribute("viewBox", [0, 0, width, height].join(" "))
          plot.setAttribute("width", width)
          plot.setAttribute("height", height)
        }
        const assert = (test, message) => {
          if (!test) throw new Error(message)
        }
        const near = (a, b) => Math.abs(a - b) < 0.01
        const covers = (r, p) =>
          r.x <= p.x &&
          p.x <= r.x + r.width &&
          r.y <= p.y &&
          p.y <= r.y + r.height
        const { arrowPath, loadInteraction } = await import(hostName)
        const reader = await loadInteraction()
        const marks = composeMarks([
          { kind: "reading", id: "start", record: 1, label: "Start", value: 10 },
          { kind: "reading", id: "end", record: 2, label: "End", value: 15 },
          { kind: "change", id: "gain", subjects: ["start", "end"], label: "Gain" }
        ])
        size(320, 180)
        const arrow = { kind: "arrow", x1: 30, y1: 90, x2: 150, y2: 90 }
        const arrowNote = annotateMark(marks.project("gain", arrow, "annotation"))
        const layer = await mountAnnotationLayer(plot, {
          width: 320, height: 180, annotations: [arrowNote], obstacles: []
        })
        const subject = plot.querySelector('[data-annotation-id="gain"] [data-annotation-subject]')
        assert(subject?.getAttribute("d") === arrowPath(arrow), "Shared arrow changed shape in annotation layer")
        assert(plot.textContent.includes("Gain"), "Missing projected arrow label")
        layer.dispose()

        let nodeCases = 0,
          edgeCases = 0,
          contributors = 0,
          splitReturns = 0
        for (const input of inputs) {
          const owner = await createNetworkChart(input)
          const snapshot = owner.snapshot()
          const scene =
            snapshot.candidates?.[snapshot.ranking?.selected]?.scene ??
            snapshot.scene
          size(scene.width, scene.height)
          const specs = scene.nodes.map((n, i) => ({
            id: "node" + i,
            type: "callout",
            nodeId: n.id,
            label: n.label
          }))
          const groups = scene.edges.map((edge, i) => {
            const source = edge.records?.at(-1)?.id ?? edge.id
            if (source !== edge.id) contributors++
            return {
              id: "edge" + i,
              type: "label",
              edgeId: source,
              part: edge.part,
              label: source
            }
          })
          const frame = networkAnnotationFrame(plot, snapshot, [
            ...specs,
            ...groups,
            {
              id: "absent",
              type: "label",
              edgeId: "missing-edge",
              label: "missing"
            }
          ])
          assert(
            frame.annotations.length === specs.length + groups.length,
            input.kind + " lost a subject"
          )
          if (scene.edges.length) {
            assert(frame.routeObstacles.length > 0, "Missing route occupancy")
            const obstacle = frame.routeObstacles.find(r =>
              r.x >= 10 && r.x + 10 < frame.width && r.y >= 0 && r.y < frame.height)
            if (obstacle) {
              const { x, y } = obstacle
              const plan = reader.motionAnnotations({
                width: frame.width, height: frame.height, obstacles: frame.routeObstacles,
                items: [{ id: "cross", kind: "arrow", from: { x: x - 10, y }, to: { x: x + 10, y } }]
              })
              assert(plan.readings[0].status === "obstacle", "Arrow crossed a reserved route")
            }
          }
          for (const [i, n] of scene.nodes.entries()) {
            const mark = frame.annotations[i]
            assert(
              near(mark.x, n.x) && near(mark.y, n.y),
              input.kind + " node anchor " + n.id
            )
            nodeCases++
          }
          for (const [i, e] of scene.edges.entries()) {
            const mark = frame.annotations[specs.length + i]
            assert(
              frame.obstacles.some((o) => covers(o, mark)),
              input.kind + " edge subject outside all painted bounds: " + e.id
            )
            edgeCases++
          }
          if (input.kind === "arc" && scene.edges.length) {
            const e = scene.edges[0]
            const path = document.createElementNS(ns, "path")
            path.setAttribute("d", e.path)
            plot.append(path)
            const mark = frame.annotations[specs.length]
            const mid = path.getPointAtLength(path.getTotalLength() / 2)
            assert(
              near(mark.x, mid.x) && near(mark.y, mid.y),
              "arc must follow the painted curve"
            )
            path.remove()
          }
          if (scene.edges.some((e) => e.part === "out")) {
            splitReturns++
            const idx = scene.edges.findIndex((e) => e.part === "out")
            const other = scene.edges.findIndex(
              (e) => e.id === scene.edges[idx].id && e.part === "in"
            )
            const from = frame.annotations[specs.length + idx],
              to = frame.annotations[specs.length + other]
            assert(
              from.x !== to.x || from.y !== to.y,
              "return stubs resolved to the same anchor"
            )
          }
          owner.dispose()
        }
        const direct = {
          version: 1,
          chart: "StreamPhysicsFrame",
          width: 120,
          height: 100,
          gravity: { x: 0, y: 0 },
          ticks: 3,
          priority: "separation",
          budget: 100,
          bodies: [
            {
              id: "probe",
              radius: 3,
              position: { x: 25, y: 30 },
              velocity: { x: 6, y: 1 },
              target: { x: 25, y: 30 },
              alternatives: []
            }
          ]
        }
        const owner = await createPhysicsChart(direct)
        const note = [
          { type: "callout", id: "track", bodyId: "probe", label: "Sensor A" }
        ]
        const snap = owner.snapshot()
        const timed = reader.motionAnnotations(physicsMotionRequest(snap, {
          source: direct, tick: 3, tickMs: 500
        }))
        const probe = timed.readings[0]
        assert(probe.velocity.x === 12 && probe.velocity.y === 2, "Lost simulation tick scale")
        assert(probe.anchor.x === 43 && probe.anchor.y === 33 && probe.status === "shown",
          "Motion and ordinary annotation must share the simulation anchor")
        assert(probe.torqueNm === undefined, "Inferred a force from a position")
        const heading = reader.motionAnnotations(physicsMotionRequest(snap, {
          source: direct, tick: 3, tickMs: 500, minimize: "ink",
          questions: [{ id: "toward", kind: "direction", subjects: ["probe"] }]
        }))
        assert(heading.evidence.answers[0].covered && heading.readings[0].glyph === "heading",
          "Missing compact direction cue for a physics trace")
        size(direct.width, direct.height)
        const initial = physicsAnnotationFrame(plot, snap, note, {
          source: direct,
          tick: 0
        })
        const mount = await mountAnnotationLayer(plot, initial)
        const center = () => {
          const circle = plot.querySelector(
            '[data-annotation-id="track"] circle'
          )
          return [
            Number(circle.getAttribute("cx")),
            Number(circle.getAttribute("cy"))
          ]
        }
        const before = center()
        const next = physicsAnnotationFrame(plot, snap, note, {
          source: direct,
          tick: 3
        })
        mount.update(next)
        const after = center()
        const newBody = {
          ...direct.bodies[0],
          id: "second",
          position: { x: 8, y: 55 },
          target: { x: 8, y: 55 }
        }
        const pushed = owner.push(newBody)
        const expanded = physicsAnnotationFrame(
          plot,
          pushed,
          [...note, { id: "second-note", bodyId: "second", label: "Second" }],
          {
            source: { ...direct, bodies: [...direct.bodies, newBody] },
            tick: 2
          }
        )
        mount.update(expanded)
        assert(
          plot.querySelectorAll("[data-annotation-label]").length === 2,
          "new body annotation was not painted"
        )
        const recipeOwner = await createPhysicsChart(recipe)
        const out = recipeOwner.snapshot(),
          body = out.projection.request.bodies[0]
        const cooked = physicsAnnotationFrame(plot, out, [
          { type: "callout", pointId: body.id, label: "Parcel" }
        ])
        assert(
          cooked.annotations[0].x === out.report.optimized.positions[0].x,
          "recipe body position"
        )
        assert(
          cooked.obstacles[0].width === 2 * body.radius,
          "recipe body size"
        )
        let mismatched = false
        try {
          physicsAnnotationFrame(plot, pushed, note, { source: direct })
        } catch {
          mismatched = true
        }
        assert(mismatched, "direct metadata must match the native body count")
        plot.style.width = "237px"
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        mount.dispose()
        owner.dispose()
        recipeOwner.dispose()
        plot.remove()
        return {
          nodeCases,
          edgeCases,
          contributors,
          splitReturns,
          before,
          after
        }
      },
      { api, hostName, feedName, inputs, recipe }
    )
    await assertDeferredPaint()
    assert.deepEqual(result.before, [25, 30])
    assert.deepEqual(result.after, [43, 33])
    assert.ok(
      result.nodeCases > 50 &&
        result.edgeCases > 30 &&
        result.contributors > 0 &&
        result.splitReturns > 0
    )
    console.log(
      "Packed frame annotations checked",
      result.nodeCases,
      "node and",
      result.edgeCases,
      "edge subjects on native network layouts. The physics callout moved from (25,30) to (43,33) and accepted another body."
    )
  },
  hostName,
  [
    { name: hostName, specifier: api, tarball: staticHost },
    { name: feedName, specifier: feedName, tarball: feeds }
  ]
)
