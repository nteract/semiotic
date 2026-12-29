import { checkCustomCharts } from "./check-custom-charts.mjs"
import { checkLinkedBrushes, checkLinkedFlow, checkLinkedRecords, checkLinkedRevisions, checkLiveHighlights, installCrossHighlightCheck } from "./check-cross-highlights.mjs"
import { checkLinkedRecovery } from "./check-linked-recovery.mjs"
import { checkLiveWindowReading } from "./live-window-reading.mjs"
import { checkContinuity } from "./check-continuity.mjs"
import { checkMotionAnnotations } from "./check-motion-annotations.mjs"
import { checkMovingBins } from "./moving-bin-reading.mjs"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFile, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { chartFeedRequest } from "./chart-feed-requests.mjs"
import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"
import { reviewCases } from "./review-chart-requests.mjs"
import { nativeCharts, styledNativeCharts, networkChoices, pagedScatter, directionCases } from "./native-chart-requests.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [staticArchive, communicationArchive, scatterArchive, feedsArchive, snapshotArchive, compiler] = process.argv.slice(2)
assert.ok(staticArchive && communicationArchive && scatterArchive && feedsArchive && snapshotArchive && compiler,
  "Pass the static-host, communication, scatter-host, chart-feeds and snapshot tarballs and the scatter compiler")
const host = "@semiotic-experiment/static-host"
const communication = "@semiotic-experiment/communication"

const extras = [[communication, communicationArchive], ["@semiotic-experiment/scatter-host", scatterArchive],
  ["@semiotic-experiment/chart-feeds", feedsArchive], ["@semiotic-experiment/snapshot", snapshotArchive]]
  .map(([name, tarball]) => ({ name, specifier: name, tarball }))
extras.push({ name: host, specifier: host + "/reading-annotations", tarball: staticArchive })
extras.push({ name: "@semiotic-experiment/chart-feeds", specifier: "@semiotic-experiment/chart-feeds/linked", tarball: feedsArchive })
await withPackedBrowser(staticArchive, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await copyFile(new URL("../packages/communication/test/typed-owners.mts", import.meta.url), join(consumer, "typed-owners.mts"))
    // Assert exact agreement of both public unions with the registry used by Rust.
    const vocab = JSON.parse(await readFile(new URL("../contracts/frame-vocabulary.json", import.meta.url)))
    const roster = items => JSON.stringify(Object.fromEntries(items.map(({ id }) => [id, true])))
    await writeFile(join(consumer, "frame-keys.mts"), `
      import type { ContinuityFrame, ReadingFact } from "@semiotic-experiment/static-host"
      type Frame = Parameters<ContinuityFrame["pinReading"]>[1][number]
      const frames: Record<Frame, true> = ${roster(vocab.frames)}
      const facts: Record<ReadingFact, true> = ${roster(vocab.facts)}
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--noEmit", "--strict", "--exactOptionalPropertyTypes", "--target", "es2022",
      "--module", "nodenext", "typed-owners.mts", "frame-keys.mts"], { cwd: consumer, stdio: "inherit" })

    const cli = join(consumer, "node_modules", communication, "dist/cli.mjs")
    const trace = (amount, revision) => {
      const inputs = ["North", "South"].map((category, i) =>
        ({ sourceId: String(i), category, markId: category, value: i ? 2 : amount }))
      return { revision, unit: "USD", aggregate: "sum", inputs,
        groups: inputs.map(({ sourceId, ...rest }) => ({ ...rest, sourceIds: [sourceId] })) }
    }
    const change = { before: trace(1, 1), after: trace(3, 2), left: "North", right: "South" }
    const explained = JSON.parse(execFileSync(process.execPath, [cli, "change"], {
      encoding: "utf8", input: JSON.stringify(change)
    }))
    assert.deepEqual([explained.before.leader, explained.after.leader, explained.shift], ["South", "North", 2])
    assert.deepEqual(explained.changes.map(row => row.sourceId), ["0"])
    assert.deepEqual(await page.evaluate(async input =>
      (await import("@semiotic-experiment/communication")).explainTotalChange(input), change), explained)
    const paged = JSON.parse(execFileSync(process.execPath, [cli, "answer"], {
      encoding: "utf8", input: JSON.stringify(pagedScatter()),
      env: { ...process.env, SEMIOTIC_SCATTER_BINARY: resolve(compiler) }
    }))
    assert.equal(paged.coverage.observedRows, 101)
    assert.equal(paged.status, "answered")
    assert.deepEqual(paged.citations.map(row => row.id), ["point-100"])

    const nativeSource = { ...nativeCharts.Scatterplot,
      points: { size: { domain: [0, 10], range: [2, 6], label: "Units" } },
      commands: [{ op: "replace", expectedRevision: 0, rows: [
        { id: "A", x: 2, y: 3, size: 0, category: "North" }, { id: "B", x: 2, y: 3, size: 5 },
        { id: "C", x: 2, y: 3 }, { id: "D", x: 2, size: 4 }
      ] }] }
    const request = { sourceId: "observations", question: { kind: "table" } }
    const sized = JSON.parse(execFileSync(process.execPath, [cli, "answer"], {
      encoding: "utf8", input: JSON.stringify({ nativeSource, request }),
      env: { ...process.env, SEMIOTIC_SCATTER_BINARY: resolve(compiler) }
    }))
    assert.deepEqual(sized.table.rows.map(row => row.details), [
      { category: "North", size: 0, sizeLabel: "Units", coincident: 1 },
      { size: 5, sizeLabel: "Units", coincident: 1 },
      { size: null, sizeLabel: "Units", coincident: null },
      { size: 4, sizeLabel: "Units", coincident: null }
    ])
  }
  const provisional = await page.evaluate(async () => {
    const { mountChart, loadStaticEvidenceRenderer } = await import("@semiotic-experiment/static-host")
    const { observeChartAnswer } = await import("@semiotic-experiment/communication")
    const chart = mountChart(document.querySelector("aside"), {
      version: 4, chart: "line", plot: { width: 320, height: 200 },
      rows: [{ id: "A", x: 0, y: 1 }, { id: "B", x: 1, y: 4 }],
      styleRules: [{ when: { field: "id", eq: "B" }, style: { dataState: "projected" } }]
    })
    try {
      await chart.ready
      const request = { sourceId: "prediction", question: { kind: "lookup", id: "B" } }
      const answer = await observeChartAnswer(chart, request, { pageSize: 1 })
      const rendered = (await loadStaticEvidenceRenderer())(answer.chart)
      await chart.update({ styleRules: [] })
      const settled = await observeChartAnswer(chart, request)
      return [answer.citations[0].dataState, rendered.semanticScene.table.rows[0].details.dataState,
        rendered.svg.includes('data-state="projected"'), settled.citations[0].dataState ?? null]
    } finally {
      chart.dispose()
    }
  })
  assert.deepEqual(provisional, ["projected", "projected", true, null])
  const evidence = await page.evaluate(async () => {
    const { suggestChartViews } = await import("@semiotic-experiment/communication")
    const reader = await (await import("@semiotic-experiment/static-host")).loadInteraction()
    const ids = Array.from({ length: 12 }, (_, i) => "s" + i)
    const signals = Object.fromEntries(ids.map((id, i) => [id, [0, i % 2, 1, 1]]))
    const request = { signals, views: ids.map(id => ({ id, cost: 1, shows: [id] })),
      questions: ids.map(id => ({ id, required: true })) }
    return [{ evidence: request }, { evidence: { ...request, caseIndex: 0 } }].map(input => {
      const result = suggestChartViews(input, reader)
      return [JSON.stringify(result) === JSON.stringify(suggestChartViews(input)), result.best?.views]
    })
  })
  assert.deepEqual(evidence, [[true, ["s0", "s1"]], [true, ["s1"]]])
  const reusable = await page.evaluate(async () => {
    const { suggestChartViews } = await import("@semiotic-experiment/communication")
    const reader = await (await import("@semiotic-experiment/static-host")).loadInteraction()
    const signals = { grid: [0, 0, 1], links: [0, 1, 2], direct: [false, true, true] }
    const views = [{ id: "Grid", shows: ["grid"], cost: 1 }, { id: "Diagram", shows: ["links"], cost: 1 }]
    const input = { evidence: { signals, views, questions: [{ id: "direct" }], caseIndex: 2, preferReusable: true } }
    return [suggestChartViews(input, reader).best.views, suggestChartViews(input).best.views]
  })
  assert.deepEqual(reusable, [["Diagram"], ["Diagram"]])
  // A font change can move a word without a new dataset or a different plot.
  const reflow = await page.evaluate(async () => {
    const { mountWordCloud } = await import("@semiotic-experiment/chart-feeds")
    const reader = await (await import("@semiotic-experiment/static-host")).loadInteraction()
    const cloud = await mountWordCloud(document.querySelector("aside"), {
      data: ["iiiiii", "WWWW", "atlas"].map((text, i) => ({ id: text, text, fontSize: 18, weight: i + 1 }))
    })
    try {
      const before = await reader.captureLayout(cloud)
      const read = cloud.semanticScene
      let refusal
      cloud.semanticScene = async (offset, limit) => {
        if (offset === 1) await cloud.update({ theme: { version: 1, typography: { fontFamily: "monospace" } } })
        return read(offset, limit)
      }
      try { await reader.captureLayout(cloud, { pageSize: 1 }) }
      catch (error) { refusal = error.message }
      cloud.semanticScene = read
      const after = await reader.captureLayout(cloud, { pageSize: 1 })
      const change = reader.layoutStability(before, after)
      return { refusal, sameSource: before.sourceRevision === after.sourceRevision, resized: change.plotChanged,
        moved: change.unchanged < change.matched }
    } finally { cloud.dispose() }
  })
  assert.deepEqual(reflow, { refusal: "Chart changed during layout capture", sameSource: true, resized: false, moved: true })

  // Compare the actual plotted wings, including stroke paint and the absence
  // of duplicate native ink. The host still owns label-aware placement.
  const pairs = directionCases.map(({ input, ...sample }) => {
    const binary = join(dirname(resolve(compiler)), "semiotic4-static")
    const native = JSON.parse(execFileSync(binary, ["evidence"], { encoding: "utf8", input: JSON.stringify(input) }))
    assert.equal(native.evidence.direction.status, sample.status, sample.name)
    return { ...sample, input, native }
  })
  await page.evaluate(async cases => {
    const { mountConnectedScatterplot, mountLine, loadStaticEvidenceRenderer } = await import("@semiotic-experiment/static-host")
    const render = await loadStaticEvidenceRenderer()
    // Connected exports enforce complete pairs even before retention.
    const invalid = { version: 4, chart: "connected-scatterplot", capacity: 1, plot: { width: 180, height: 96 },
      rows: [{ id: "missing", x: 1 }, { id: "last", x: 2, y: 4 }] }
    let rejection
    try { render(invalid) } catch (error) { rejection = error.code }
    if (rejection !== "invalidConnectedPoint") throw Error("Accepted an incomplete pair before eviction")
    const host = document.createElement("div")
    host.style.width = "840px"
    document.body.append(host)
    const read = root => {
      const arrow = root?.matches("path") ? root : root?.querySelector("path")
      if (arrow) {
        const points = arrow.getAttribute("d").match(/[-+.\de]+/g).map(Number)
        if (points.length !== 14 || arrow.getAttribute("fill") !== "#ffffff" || !arrow.getAttribute("d").endsWith("Z"))
          throw Error("Expected a closed white arrow with a stem")
        return [[arrow.getAttribute("stroke"), ...points]]
      }
      return Array.from(root?.querySelectorAll("line") ?? [], line => [
      line.closest("[stroke]").getAttribute("stroke"),
      ...["x1", "y1", "x2", "y2", "stroke-width"].map(k => Number(line.closest("[" + k + "]").getAttribute(k)))
    ])
    }
    // Fractional theme metrics round to the browser's layout grid. Bound
    // the resulting screen-space difference to a hundredth of a CSS pixel.
    const matches = (a, b) => a.length === b.length && a.every(([color, ...values], i) =>
      color === b[i][0] && values.every((value, j) => Math.abs(value - b[i][j + 1]) < 0.01))
    try {
      for (const { name, input, status, native } of cases) {
        const { version, chart, rows, ...options } = input
        const intrinsic = new DOMParser().parseFromString(native.svg, "image/svg+xml")
        const cue = intrinsic.querySelector('[data-layer="path-direction"]')
        const expected = read(cue)
        if (expected.length !== (status === "shown" ? (chart === "line" ? 2 : 1) : 0)) throw Error(name + " native wings")
        const wasm = render(input)
        if (wasm.svg !== native.svg || JSON.stringify(wasm.semanticScene) !== JSON.stringify(native.semanticScene) ||
            JSON.stringify(wasm.evidence) !== JSON.stringify(native.evidence))
          throw Error(name + " WASM export differs")
        for (const renderer of ["canvas", "svg"]) {
          const mount = chart === "line" ? mountLine : mountConnectedScatterplot
          const owner = mount(host, { ...options, data: rows, animation: false }, { renderer })
          try {
            await owner.ready
            const actual = host.querySelector('[data-annotation-id="path-direction"]')
            const notes = (await owner.annotationScene()).annotations
            if (host.querySelector('[data-layer="path-direction"]') || notes.length !== native.evidence.annotationCount ||
                actual?.getAttribute("aria-label") !== cue?.getAttribute("aria-label") ||
                !matches(read(actual), expected))
              throw Error(name + " " + renderer + " " + JSON.stringify({ expected, actual: read(actual), notes,
                scale: host.querySelector('[data-layer="marks"]').getScreenCTM().a,
                size: host.querySelector("svg").getBoundingClientRect().toJSON() }))
            if (name.endsWith("exact clearance")) {
              const revision = (await owner.semanticScene()).sourceRevision
              for (const [width, count] of [[120, 0], [840, 1]]) {
                host.style.width = width + "px"
                const limit = performance.now() + 3000
                while ((await owner.annotationScene()).annotations.length !== count && performance.now() < limit)
                  await new Promise(requestAnimationFrame)
                if (host.querySelectorAll('[data-annotation-id="path-direction"]').length !== count ||
                    (await owner.semanticScene()).sourceRevision !== revision)
                  throw Error(name + " " + renderer + " stale cue or changed source after resize to " + width)
              }
            }
          } finally { owner.dispose() }
        }
      }
    } finally { host.remove() }
  }, pairs)
  console.log(browserEngine + " matched " + pairs.length + " native direction cases on Canvas and SVG.")

  // The highlight dots occupy too little of a filled area for the full-image
  // comparison to catch a missing opacity factor. Sample their ink directly.
  const highlights = await page.evaluate(async () => {
    const { mountArea } = await import("@semiotic-experiment/chart-feeds")
    const rows = [1, 2, 3].map(n => ({ id: String(n), values: [n] }))
    const alphas = []
    for (const opacity of [0, 0.5]) {
      const host = document.querySelector("aside")
      const owner = await mountArea(host, {
        plot: { width: 300, height: 160 }, data: { series: ["A"], rows },
        styleRules: [{ when: true, style: { radius: 8, fill: "#ff0000", opacity, fillOpacity: 0.5 } }]
      }, { animation: false })
      try {
        await owner.ready
        const canvas = host.querySelector("canvas")
        const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height)
        let peak = 0
        // Only pure red lies above the filled area. Blended edge pixels
        // also carry the opacity of the chart underneath the dot.
        for (let i = 0; i < data.length; i += 4)
          if (data[i] === 255 && !data[i + 1] && !data[i + 2]) peak = Math.max(peak, data[i + 3])
        alphas.push(peak)
      } finally { owner.dispose() }
    }
    return alphas
  })
  assert.equal(highlights[0], 0, "zero opacity hides the reading dots")
  assert(Math.abs(highlights[1] - 64) <= 1, "combined highlight opacity " + highlights[1])

  // Use the same sources as the MCP archive check. Compare the complete
  // readings and geometry, excluding revision clocks and host presentation metadata.
  const portable = ({ sourceRevision, sourceGeneration, evidence: { presentation, ...evidence }, ...rest }) => ({ ...rest, evidence })
  // WebKit's Mercator round trip can land at 119.99999999999994 for 120.
  // Only projected coordinates may drift. IDs, source values, visibility,
  // navigation and all other profiles still require exact equality.
  function comparePages(actual, expected, label) {
    if (["GeoFrame", "GeoCustomChart"].includes(expected.evidence.component)) {
      for (const [index, row] of actual.table.rows.entries()) {
        const reference = expected.table.rows[index]?.shape
        if (!row.shape || !reference) continue
        for (const key of ["x", "y", "width", "height"]) {
          if (!(key in reference)) continue
          assert(Math.abs(row.shape[key] - reference[key]) < 1e-9,
            `${label} ${row.id} projected ${key}: ${row.shape[key]} vs native ${reference[key]}`)
          row.shape[key] = reference[key]
        }
      }
    }
    assert.deepEqual(portable(actual), portable(expected), label)
  }
  // Compare the painted tick positions too when only some rows supply x.
  // The native regression test independently checks the 0, 90 and 360 px locations.
  const mixedX = ["BumpChart", "AreaChart", "StackedAreaChart", "DifferenceChart", "MultiAxisLineChart"]
    .map(component => [component, { ...nativeCharts[component], plot: { width: 360, height: 180 },
      data: { series: ["A", "B"], rows: [
        { id: "start", x: 0, values: [3, 8] }, { id: "middle", values: [2, 4] }, { id: "end", x: 4, values: [8, 5] }
      ] } }])
  // A split route, an unmeasured island and a measured zero share a map.
  // Exercise both fitted projections, a fixed camera and a cost layout.
  const ports = [{ id: "west", position: [170, 0], value: 4 }, { id: "east", position: [-170, 0], value: 16 }]
  const routes = [{ id: "trip", source: "west", target: "east", value: 90 }]
  const islands = [{ id: "seam", rings: [[[177,8],[-177,8],[-177,12],[177,12],[177,8]]] },
    { id: "zero", value: 0, rings: [[[-175,-12],[-165,-12],[-165,12],[-175,12],[-175,-12]]] }]
  const maps = [{}, { projection: "equirectangular", theme: "dark" },
    { view: { center: [180, 0], zoom: 2 } }, { origin: [180, 0] }].map(options => ["GeoFrame", {
      ...nativeCharts.GeoFrame, plot: { width: 640, height: 360 },
      data: { points: ports, lines: routes, ...(!options.origin && { areas: islands }) }, ...options
    }])
  // The single-world maps add a coast around the pole, a region wider than half
  // the globe, a route over the pole and records an inset or the far side hides.
  const coast = Array.from({ length: 25 }, (_, i) => [(i * 15 + 187) % 360 - 180, -72 + 4 * Math.sin(i * Math.PI / 4)])
  const wide = [[-150,-40],[-50,-45],[60,-40],[150,-45],[155,40],[50,45],[-60,40],[-150,45],[-150,-40]]
  const worlds = [["equalEarth"], [{ type: "naturalEarth", meridian: 150 }], ["orthographic"], ["albersUsa"], ["equirectangular"], ["mercator"],
    ["orthographic", { view: { center: [-100, 40], zoom: 2 } }], ["orthographic", { view: { center: [10, -88], zoom: 1.5 } }],
    ["albersUsa", { view: { center: [-110, 35], zoom: 4 } }], ["equalEarth", { view: { center: [170, 10], zoom: 3 }, theme: "dark" }]]
  for (const [projection, extra] of worlds) maps.push(["GeoFrame", {
    ...nativeCharts.GeoFrame, plot: { width: 640, height: 360 }, projection, graticule: true, ...extra, data: {
      areas: [...islands, { id: "coast", value: 3, rings: [coast] }, { id: "wide", value: 5, rings: [wide, [[-10,-10],[20,-10],[20,15],[-10,15],[-10,-10]]] },
        { id: "utah", value: 2, rings: [[[-114,37],[-109,37],[-109,41],[-111,41],[-111,42],[-114,42],[-114,37]]] },
        { id: "interior", value: 1, rings: [[[-160,62],[-141,62],[-141,67],[-160,67],[-160,62]]] }],
      points: [...ports, { id: "honolulu", position: [-157.9, 21.3], value: 7 }, { id: "reno", position: [-119.8, 39.5], value: 2 }],
      lines: [...routes, { id: "north", from: "reno", to: projection === "equirectangular" || projection === "mercator" ? [0, 20] : [60, 45], value: 30 }]
    }
  }])
  await page.evaluate(checkLiveHighlights)
  await page.evaluate(checkLinkedRevisions)
  await checkCustomCharts(page)
  await checkLinkedRecords(page, browserEngine)
  await checkLinkedFlow(page, nativeCharts.SankeyDiagram)
  await checkLinkedFlow(page, { ...nativeCharts.ProcessSankey, plot: nativeCharts.SankeyDiagram.plot }, "mountProcess")
  await checkProcessInk(page, join(dirname(resolve(compiler)), "semiotic4-network"))
  await checkLinkedRecovery(page, nativeCharts.SankeyDiagram)
  await checkLinkedBrushes(page)
  await page.evaluate(installCrossHighlightCheck)
  // Native process delivery tables lane anchors, so it is compared with the layout owner.
  // check-process.mjs reads the mounted chart, which tables transfers and their times.
  // The mounted scatterplot matrix is a composition of linked charts, which check-scatterplot-matrix.mjs reads.
  // The solver's one drawing of it stays the static and native rendering, so no mount is compared with it here.
  const composed = name => name === "ScatterplotMatrix"
  const mounted = Object.entries(nativeCharts).filter(([name]) => !composed(name))
  const styled = styledNativeCharts.filter(([name, s]) => !composed(name) && !["force", "process"].includes(s.kind))
  // Plot recipes have their own typed native grammar, exercised in check-native-views.
  const review = reviewCases.filter(({ input }) => !["calendar-heatmap", "big-number", "unit-pile"].includes(input.chart)).map(({ component, input }) => {
    // The raw network solver takes just the graph. Match the evidence title
    // to its kind and test presentation separately in the adapter gallery.
    if (input.nodeLabels) {
      const { kind, nodes, edges } = input
      return [component, { kind, nodes, edges, title: kind }]
    }
    return [component, input]
  })
  for (const [component, source] of [...mounted, ...mixedX, ...maps, ...styled, ...review]) {
    const binary = component === "Scatterplot" ? resolve(compiler) :
      join(dirname(resolve(compiler)), source.kind ? "semiotic4-network" : "semiotic4-static")
    const native = JSON.parse(execFileSync(binary, ["evidence"], { encoding: "utf8", input: JSON.stringify(source) }))
    const headless = ["force", "process", "arc", "radial"].includes(source.kind)
    const solverMount = source.version === 1 && frameworkCharts.find(([name]) => name === source.chart)?.[1]
    const surfaces = solverMount ? [source.plot ? "canvas" : "svg"] : headless ? ["headless"] : source.kind && source.kind !== "treemap" ? ["canvas"] : ["svg", "canvas"]
    for (const renderer of surfaces) {
      const result = await page.evaluate(async ({ component, source, renderer, svg, solverMount }) => {
        const element = document.querySelector("aside")
        const statics = await import("@semiotic-experiment/static-host")
        const options = { renderer, animation: false }
        let chart
        if (solverMount) {
          const feeds = await import("@semiotic-experiment/chart-feeds")
          const { version, chart: profile, ...request } = source
          if (!source.plot) element.style.width = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement.getAttribute("width") + "px"
          chart = await feeds[solverMount](element, request, options)
        } else if (source.kind) {
          const feeds = await import("@semiotic-experiment/chart-feeds")
          const { kind, ...request } = source
          const mounts = { tree: "mountTree", circlepack: "mountCirclePack", orbit: "mountOrbit",
            treemap: "mountTreemap", chord: "mountChord", sankey: "mountSankey" }
          chart = renderer === "headless" ? await feeds.createNetworkChart({ kind, nodes: source.nodes, edges: source.edges })
            : await feeds[mounts[kind]](element, { ...request, animation: false }, options)
        } else if (component === "ConnectedScatterplot") {
          chart = statics.mountConnectedScatterplot(element, { plot: source.plot, data: source.rows, ...(source.theme && { theme: source.theme, styleRules: source.styleRules }), animation: false }, options)
        } else if (component === "Scatterplot") {
          const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
          chart = await mountScatterplot(element, { plot: source.plot, idField: "id", data: source.commands[0].rows, capacity: source.capacity, ...(source.theme && { theme: source.theme, points: source.points }), animation: false }, options)
        } else if (source.view) {
          const feeds = await import("@semiotic-experiment/chart-feeds")
          const mount = component === "WaterfallChart" ? feeds.mountWaterfall : feeds["mount" + component]
          const { chart: _, ...request } = { ...source.source, ...source.view }
          chart = await mount(element, { ...request, ...(component === "WaterfallChart" && { idField: "id" }), animation: false }, options)
        } else chart = statics.mountChart(element, source, options)
        try {
          await chart.ready
          const page = await chart.semanticScene()
          if (renderer === "headless") return { page }
          await window.checkCrossHighlights(component, chart, element, page)
          if (solverMount && renderer === "svg") {
            const root = element.querySelector("svg")
            const scene = new DOMParser().parseFromString(svg, "image/svg+xml")
            const groups = [...root.querySelectorAll("[data-record-mark]")]
            const ids = [...scene.querySelectorAll("[data-source-id]")].map(g => g.getAttribute("data-source-id"))
            const swatch = document.createElement("canvas").getContext("2d")
            function color(value) { swatch.fillStyle = value; return swatch.fillStyle }
            const styles = groups.map(g => [color(getComputedStyle(g).color), Number(getComputedStyle(g).opacity)])
            const expected = [...scene.querySelectorAll("[data-source-id]")].map(g => {
              const shape = g.querySelector("path, circle") ?? g.querySelectorAll("rect")[1]
              return [color(shape.getAttribute("stroke") || shape.getAttribute("fill")), Number(g.getAttribute("opacity"))]
            })
            return { page, ids, styles, expected }
          }
          if (renderer === "svg") {
            const painted = Array.from(element.querySelectorAll("svg [data-source-id]"), node => node.getAttribute("data-source-id"))
            return { page, painted }
          }
          // Parse the native mark colors, including inherited group fills. Every
          // one must also appear on the bitmap, beyond just a nonempty canvas.
          const scene = new DOMParser().parseFromString(svg, "image/svg+xml")
          if (solverMount) {
            // Compare the actual plot, excluding the SVG axes outside the Canvas.
            // Thin strokes, partial pixels and translucent fills need not have
            // even one opaque pixel in the authored color.
            const plot = scene.querySelector("svg > svg")
            if (!plot) throw Error("Missing native plot for " + component)
            const ids = Array.from(plot.querySelectorAll("[data-source-id]"), el => el.getAttribute("data-source-id"))
            const mounted = element.querySelector("canvas")
            const { width, height } = mounted
            const raster = async (node, w, h, readOften = node !== plot) => {
              const snapshot = document.createElement("canvas")
              snapshot.width = w
              snapshot.height = h
              node.setAttribute("font-family", "sans-serif")
              const image = new Image()
              image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(node))
              await image.decode()
              // Read both frames on the same raster path. Linux WebKit can
              // switch backends between SVG draws and round edge coverage
              // differently. Compare the plot on the mounted Canvas path.
              const context = snapshot.getContext("2d", { willReadFrequently: readOften })
              context.drawImage(image, 0, 0, w, h)
              return context.getImageData(0, 0, w, h).data
            }
            // The root SVG and the mounted axes share one plot-relative
            // coordinate space. A correct plot alone can hide clipped axes.
            const { width: w, height: h, plot: box } = page.evidence
            const root = scene.documentElement
            if (root.getAttribute("viewBox") !== [-box.x, -box.y, w, h].join(" ") ||
              plot.getAttribute("overflow") !== "hidden" ||
              Number(plot.getAttribute("x")) || Number(plot.getAttribute("y")) ||
              Number(plot.getAttribute("width")) !== box.width || Number(plot.getAttribute("height")) !== box.height)
              throw Error(component + " native plot viewport or clipping disagrees with the frame")
            const surface = element.querySelector("svg[data-furniture]")
            if (surface) {
              const furniture = surface.cloneNode(true)
              furniture.removeAttribute("style")
              const drawing = await raster(root, w, h)
              const axes = await raster(furniture, w, h)
              for (let i = 0; i < w * h; i++) {
                const x = i % w, y = Math.floor(i / w)
                if (x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height) continue
                if (drawing[i * 4 + 3] !== axes[i * 4 + 3])
                  throw Error(component + " native label, tick or legend mismatch at " + x + "," + y)
              }
            }
            const actual = await raster(plot, width, height)
            const expected = mounted.getContext("2d").getImageData(0, 0, width, height).data
            if (component === "WordCloud") {
              // SVG and Canvas use different text metrics. Every measured
              // box must contain real text ink and preserve its assigned word.
              const words = Array.from(plot.querySelectorAll("text"), el => el.textContent)
              const coverage = page.table.rows.map(({ shape: box }) => {
                const count = pixels => {
                  let ink = 0
                  for (let y = Math.ceil(box.y); y < box.y + box.height; y++)
                    for (let x = Math.ceil(box.x); x < box.x + box.width; x++)
                      ink += pixels[4 * (y * width + x) + 3] / 255
                  return ink
                }
                return [count(actual), count(expected)]
              })
              return { page, ids, words, coverage }
            }
            let overlap = 0, union = 0
            for (let i = 0; i < expected.length; i += 4) {
              const a = actual[i + 3], b = expected[i + 3]
              if (!a && !b) continue
              const delta = Math.max(...[0, 1, 2].map(c => Math.abs(actual[i + c] - expected[i + c])))
              overlap += Math.min(a, b) * (1 - delta / 255)
              union += Math.max(a, b)
            }
            const similarity = overlap / union
            if (similarity < .95 && component === "AreaChart") {
              const software = await raster(plot, width, height, true)
              const describe = pixels => {
                const stripes = []
                for (let col = 0; col < 11; col++) {
                  const start = Math.round(col * width / 11), end = Math.round((col + 1) * width / 11)
                  let alpha = 0, delta = 0, colors = new Map()
                  for (let y = 0; y < height; y++) for (let x = start; x < end; x++) {
                    const i = (y * width + x) * 4
                    alpha += pixels[i + 3]
                    delta += Math.abs(pixels[i + 3] - expected[i + 3])
                    if (pixels[i + 3]) {
                      const value = pixels.slice(i, i + 4).join(",")
                      colors.set(value, (colors.get(value) ?? 0) + 1)
                    }
                  }
                  stripes.push([Math.round(alpha/255), Math.round(delta/255), [...colors].sort((a,b) => b[1]-a[1])[0]?.[0]])
                }
                const samples = [40, 180, 300, 380].map(x => Array.from({length: 8}, (_, row) =>
                  Array.from({length: 8}, (_, col) => pixels[((height - 40 + row) * width + x + col)*4+3])))
                return { stripes, samples }
              }
              return { page, ids, similarity, diagnostic: { width, height, title:source.title, svg:describe(actual), canvas:describe(expected), software: describe(software) } }
            }
            return { page, ids, similarity }
          }
          const marks = [...scene.querySelectorAll("[data-source-id]")]
          const checked = new Set()
          if (source.kind === "sankey") {
            // A 1px fill and a translucent curved stroke can round differently
            // in WebKit. Rasterize each native path as a stroke and require
            // its own ink at its own coordinates, even for repeated colors.
            const canvas = element.querySelector("canvas")
            const { width, height } = canvas
            const actual = canvas.getContext("2d").getImageData(0, 0, width, height).data
            const reference = canvas.cloneNode(false).getContext("2d")
            reference.scale(width / source.plot.width, height / source.plot.height)
            for (const edge of source.edges) {
              const id = "link:" + edge.id
              const mark = marks.find(node => node.getAttribute("data-source-id") === id)
              const color = mark?.getAttribute("stroke")
              if (!color || !CSS.supports("color", color)) throw Error("Missing native stroke for " + id)
              const alpha = Number(mark.getAttribute("opacity") ?? 1) * Number(mark.getAttribute("stroke-opacity") ?? 1)
              reference.clearRect(0, 0, source.plot.width, source.plot.height)
              reference.strokeStyle = color
              reference.globalAlpha = alpha
              reference.lineWidth = Number(mark.getAttribute("stroke-width"))
              reference.lineJoin = "round"
              reference.stroke(new Path2D(mark.getAttribute("d")))
              const expected = reference.getImageData(0, 0, width, height).data
              let interior = 0, matched = 0
              for (let i = 0; i < expected.length; i += 4) {
                if (!expected[i + 3] || expected[i + 3] !== Math.round(255 * alpha)) continue
                interior++
                if (actual[i] === expected[i] && actual[i + 1] === expected[i + 1] &&
                  actual[i + 2] === expected[i + 2] && actual[i + 3] === expected[i + 3]) matched++
              }
              // Crossings and intervening nodes can cover part of a link.
              // Require an exact RGBA match on a majority of its interior.
              if (matched * 2 <= interior) throw Error(id + " matched " + matched + "/" + interior + " interior pixels at " + color + " alpha " + alpha)
              checked.add(mark)
            }
          }
          const fills = marks.filter(mark => !checked.has(mark)).map(mark => {
            const line = mark.getAttribute("fill") === "none"
            const color = line ? mark.getAttribute("stroke") : mark.closest("[fill]")?.getAttribute("fill")
            const alpha = Number(mark.getAttribute("opacity") ?? 1) *
              Number(mark.getAttribute(line ? "stroke-opacity" : "fill-opacity") ?? 1)
            return { color, alpha }
          })
          const swatch = document.createElement("canvas").getContext("2d")
          const missing = new Set()
          for (const { color: fill, alpha } of fills) {
            // Reproduce each color and opacity on an empty swatch.
            swatch.clearRect(0, 0, 1, 1)
            swatch.globalAlpha = alpha
            if (!fill || !CSS.supports("color", fill)) throw Error(component + " missing native fill")
            swatch.fillStyle = fill
            swatch.fillRect(0, 0, 1, 1)
            missing.add(new Uint32Array(swatch.getImageData(0, 0, 1, 1).data.buffer)[0])
          }
          for (const canvas of element.querySelectorAll("canvas")) {
            if (!canvas.width || !canvas.height) continue
            const bitmap = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height)
            for (const word of new Uint32Array(bitmap.data.buffer)) {
              missing.delete(word)
              if (!missing.size) break
            }
          }
          return { page, fills: [...fills], missing: [...missing] }
        } finally { chart.dispose(); element.style.removeProperty("width") }
      }, { component, source, renderer, svg: native.svg, solverMount })
      comparePages(result.page, native.semanticScene, [component, renderer, JSON.stringify(source.projection), JSON.stringify(source.view)].filter(Boolean).join(" "))
      if (solverMount) {
        const ids = result.page.table.rows.filter(row => row.shape).map(row => row.id)
        assert.deepEqual(result.ids, ids, component + " keyed native plot")
        if (renderer === "svg") {
          assert.deepEqual(result.styles, result.expected, component + " SVG group styles")
        } else if (component === "WordCloud") {
          assert.deepEqual(result.words, result.page.table.rows.map(row => row.cells[0]))
          assert(result.coverage.every(pair => pair.every(ink => ink > 5)), "Ink inside each measured word box")
        } else {
          // The antimeridian fixture has two fragments less than half a pixel wide.
          const minimum = component === "ChoroplethMap" ? 0.8 : 0.95
          if (result.diagnostic) console.log("Area samples", JSON.stringify(result.diagnostic))
          assert(result.similarity >= minimum, component + " native and Canvas ink agreement " + result.similarity)
        }
        continue
      }
      if (renderer === "headless") continue
      if (renderer === "svg") {
        const ids = native.semanticScene.table.rows.filter(row => row.shape).map(row => row.id)
        assert.deepEqual([...new Set(result.painted)].sort(), ids.sort(), component + " keyed SVG marks")
      } else {
        assert(result.fills.length > 0, component + " native mark colors")
        assert.deepEqual(result.missing, [], component + " expected Canvas colors " + JSON.stringify(result.fills))
      }
    }
  }
  // Exercise the other half of each mount fixture, plus fitted sizes below
  // the ordinary 96px floor. Compare full pages including absolute navigation.
  const variants = []
  for (const [, source] of mounted.filter(([, s]) => s.version === 1)) {
    const [, changed] = chartFeedRequest(source.chart)
    const mount = frameworkCharts.find(([name]) => name === source.chart)[1]
    const reset = { ...source, data: changed, ...(source.layout && { layout: "identity" }) }
    const cases = [reset, source.plot ? { ...source, plot: { width: 100, height: 62 } } : { ...source, capacity: 3 }]
    for (const variant of cases) {
      const native = JSON.parse(execFileSync(join(dirname(resolve(compiler)), "semiotic4-static"), ["semantics"], {
        input: JSON.stringify(variant), encoding: "utf8"
      }))
      const { version, chart, ...request } = variant
      variants.push({ mount, request, native })
    }
  }
  const { linked, automatic } = await page.evaluate(() => window.finishCrossHighlights())
  // Tile coordinates identify basemap geometry, not data observations.
  assert.deepEqual(automatic, linked.filter(name => name !== "TileMap"))
  console.log(browserEngine + " linked " + automatic.length + " source fixtures without a members callback.")
  assert.deepEqual(linked, mounted.map(([name]) => name).filter(name => !["ForceDirectedGraph", "ProcessSankey"].includes(name)).sort())
  console.log(browserEngine + " cross-highlighted " + linked.length + " chart types in both directions.")
  const more = await page.evaluate(async variants => {
    const feeds = await import("@semiotic-experiment/chart-feeds")
    const pages = []
    for (const { mount, request, width } of variants) {
      const element = document.querySelector("aside")
      element.style.width = request.plot ? "" : width + "px"
      const chart = await feeds[mount](element, request)
      try { pages.push(await chart.semanticScene()) } finally { chart.dispose() }
    }
    return pages
  }, variants.map(({ mount, request, native }) => ({ mount, request, width: native.evidence.width })))
  variants.forEach(({ mount, native }, i) => comparePages(more[i], native, mount + " variant " + i))
  console.log(browserEngine + " matched native images, " + styled.length + " styled mounts and " + variants.length + " additional semantic pages.")
  await page.evaluate(async cases => {
    const feeds = await import("@semiotic-experiment/chart-feeds")
    const { suggestChartViews, answerChart, verifyChartAnswer } = await import("@semiotic-experiment/communication")
    const mounts = { TreeDiagram: feeds.mountTree, Treemap: feeds.mountTreemap,
      ChordDiagram: feeds.mountChord, SankeyDiagram: feeds.mountSankey }
    for (const [component, input] of Object.entries(cases)) {
      const [view] = suggestChartViews(input).suggestions
      if (view.component !== component) throw Error("Unexpected choice " + view.component)
      const chart = await mounts[component](document.querySelector("aside"), view.request)
      try {
        const hierarchy = !view.request.edges
        const id = hierarchy ? "A1" : component === "SankeyDiagram" ? "node:North" : "North"
        const question = { sourceId: "structure", question: { kind: "lookup", id } }
        const page = await chart.semanticScene()
        const saved = answerChart(page, question)
        const before = saved.citations[0].relationships
        if (hierarchy) {
          if (before.ancestors.join("/") !== "root/A") throw Error("Missing leaf path")
          // Editing a returned page must never mutate the retained index.
          page.table.rows.find(row => row.id === id).details.relationships.ancestors.length = 0
          if (!verifyChartAnswer(saved, await chart.semanticScene(), "structure")) throw Error("Aliased branch")
          await chart.reset(view.request.nodes.map(node => node.id === "A1" ? { ...node, parent: "root" } : node))
        } else {
          if (!before.links.some(link => link.id === "ne")) throw Error("Missing edge")
          await chart.reset({ nodes: view.request.nodes, edges: view.request.edges.filter(edge => edge.id !== "ne") })
        }
        const next = await chart.semanticScene()
        if (verifyChartAnswer(saved, next, "structure")) throw Error("Stale relationship still matches")
        const after = answerChart(next, question).citations[0].relationships
        if (hierarchy ? after.ancestors.join("/") !== "root" : after.links.some(link => link.id === "ne"))
          throw Error("Relationship index retained the old layout")
      } finally { chart.dispose() }
    }
  }, networkChoices)
  const suggestions = await page.evaluate(async () => {
    const { suggestChartViews } = await import("@semiotic-experiment/communication")
    const { mountConnectedScatterplot, loadInteraction } = await import("@semiotic-experiment/static-host")
    const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
    const reader = await loadInteraction()
    const rows = [{ id: "a", t: 1, x: 4, y: 2 }, { id: "b", t: 2, x: 8, y: 7 }, { id: "c", t: 3, x: 2, y: 4 }]
    const results = []
    for (const intent of ["correlation", "change-detection"]) {
      const fields = { id: "id", x: "x", y: "y", ...(intent === "change-detection" && { order: "t" }) }
      const { suggestions: [view] } = suggestChartViews({ rows, fields, intent })
      const mount = view.component === "Scatterplot" ? mountScatterplot : mountConnectedScatterplot
      const owner = await mount(document.querySelector("aside"), view.request)
      try {
        await owner.ready
        const layout = await reader.captureLayout(owner)
        const readings = (await owner.semanticScene()).table.rows
        if (view.component === "ConnectedScatterplot") {
          const placed = (await owner.annotationScene()).annotations
          if (placed.length !== 1 || placed[0].origin !== "motion" || placed[0].text !== "Latest step from b to c")
            throw Error("Expected the suggested path to mark the last step " + JSON.stringify(placed))
          const initial = owner.geometryRevision
          await owner.update({ theme: "dark" })
          if (!(owner.geometryRevision > initial)) throw Error("Missing static geometry revision")
        }
        results.push([view.component, layout.plotted, layout.coincident, readings.map(r => r.id)])
      } finally { owner.dispose() }
    }
    return results
  })
  assert.deepEqual(suggestions, ["Scatterplot", "ConnectedScatterplot"].map(name => [name, 3, 0, ["a", "b", "c"]]))
  const report = await page.evaluate(async () => {
    const { mountChart } = await import("@semiotic-experiment/static-host")
    const { annotateChartAnswer, observeChartAnswer } = await import("@semiotic-experiment/communication")
    const chart = mountChart(document.querySelector("main"), {
      version: 4, chart: "line", plot: { width: 400, height: 180 },
      title: "Measured output", axes: { y: { label: "Units" } },
      rows: [{ id: "opening", x: 1, y: 3 }, { id: "no-reading", x: 2, y: null }, { id: "afternoon", x: 3, y: 12 }],
      annotations: [{ type: "callout", pointId: "opening", label: "First shift", id: "answer-0" },
        { type: "label", pointId: "opening", label: "Withdrawn", id: "withdrawn", lifecycle: { status: "retracted" } },
        { type: "label", pointId: "absent", label: "Missing anchor", id: "absent" }]
    })
    await chart.ready
    const request = { sourceId: "shift", question: { kind: "extreme", column: 1, operation: "max" } }
    const first = await annotateChartAnswer(chart, request, { pageSize: 1 })
    const initial = Array.from(document.querySelectorAll("main [data-annotation-id]"), el => el.getAttribute("aria-label"))
    const placed = await chart.annotationScene()
    const comparison = await observeChartAnswer(chart, {
      sourceId: "shift", question: { kind: "compare", left: "opening", right: "afternoon", column: 1 }
    })
    const derived = mountChart(document.querySelector("aside"), comparison.chart)
    await derived.ready
    const derivedRows = (await derived.semanticScene()).table.rows.map(row => [row.id, row.cells, row.shape.kind])
    const empty = await derived.annotationScene()
    let rejected = false
    try { await chart.push({ id: "opening", x: 8, y: 500 }) } catch { rejected = true }
    const retainedNotes = document.querySelectorAll("main [data-annotation-id]").length
    await chart.push({ id: "closing", x: 4, y: 15 })
    const afterPush = Array.from(document.querySelectorAll("main [data-annotation-id]"), el => el.getAttribute("aria-label"))
    const kept = await chart.annotationScene()
    const stalePlacement = await chart.setAnswerAnnotations(first.answer.annotations, first.answer.source.revision)
    const next = await annotateChartAnswer(chart, request)
    window.checkPausedAnnotations = async () => {
      chart.setAnimation({ changes: true })
      await chart.animation.ready
      chart.animation.setPaused(true)
      await chart.push({ id: "night", x: 7, y: 20 })
      const paused = await chart.annotationScene()
      const reading = await observeChartAnswer(chart, request)
      chart.animation.setPaused(false)
      return [paused, await chart.annotationScene(), reading, await observeChartAnswer(chart, request)]
    }
    window.disposeAnswerCharts = () => { derived.dispose(); chart.dispose() }
    return { first, initial, placed, kept, empty, derivedRows, comparison, rejected, retainedNotes, afterPush, stalePlacement, next }
  })
  assert.equal(report.first.applied, true)
  assert.equal(report.first.answer.citations[0].id, "afternoon")
  assert.equal(report.first.answer.evidence.omittedRowCount, 1)
  assert.equal(report.initial.length, 2)
  assert.match(report.initial.join(" "), /Maximum Units.*12.*afternoon/)
  assert.equal(report.placed.scope, "placed-overlay")
  assert.equal(report.placed.status, "available")
  assert.equal(report.placed.presentedRevision, report.first.answer.source.revision)
  assert.deepEqual(report.placed.annotations.map(note => [note.id, note.origin, note.pointId, note.text]), [
    ["answer-0", "authored", "opening", report.initial[0]], ["answer-1", "answer", "afternoon", report.initial[1]]])
  assert.ok(report.placed.annotations.every(note => note.kind === "callout" && note.placement.width > 0 && note.placement.height > 0))
  assert.ok(report.empty.status === "available" && report.empty.annotations.length === 0)
  assert.deepEqual(report.kept.annotations.map(item => item.origin), ["authored"])
  assert.deepEqual(report.derivedRows, [["row-0", ["opening", 3], "rect"], ["row-2", ["afternoon", 12], "rect"]])
  assert.equal(report.comparison.comparison.difference, -9)
  assert.equal(report.rejected, true)
  assert.equal(report.retainedNotes, 2)
  assert.deepEqual(report.afterPush, ["First shift"])
  assert.equal(report.stalePlacement, false)
  assert.equal(report.next.applied, true)
  assert.equal(report.next.answer.annotations[0].pointId, "closing")
  await hoverCanvasReading(page.locator("main"), /afternoon/)
  const tooltip = page.locator("main").getByRole("tooltip")
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /afternoon.*12/)
  await page.keyboard.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  await page.locator("main").getByRole("img", { name: /Maximum Units.*15.*closing/ }).waitFor()
  assert.equal(await page.locator("aside tbody tr").count(), 2)
  await hoverCanvasReading(page.locator("aside"), /opening/)
  await hoverCanvasReading(page.locator("aside"), /afternoon/)
  const [paused, resumed, pausedReading, resumedReading] = await page.evaluate(() => window.checkPausedAnnotations())
  assert.ok(paused.paused && paused.sourceRevision > paused.presentedRevision)
  assert.equal(pausedReading.extreme.value, 20)
  assert.equal(pausedReading.source.revision, paused.sourceRevision)
  assert.equal(pausedReading.evidence.presentation.presentedRevision, paused.presentedRevision)
  assert.equal(resumedReading.evidence.presentation.presentedRevision, resumedReading.source.revision)
  assert.deepEqual(paused.annotations.map(note => note.origin), ["authored"])
  assert.ok(!resumed.paused && resumed.presentedRevision === resumed.sourceRevision)
  await page.evaluate(() => window.disposeAnswerCharts())
  const crossings = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const { observeChartAnswer } = await import("@semiotic-experiment/communication")
    const chart = mountLine(document.querySelector("main"), { aggregate: { size: 10, stat: "mean" },
      data: [{ x: 1, y: 0 }, { x: 2, y: 10 }, { x: 11, y: 5 }, { x: 12, y: 5 }] })
    try {
      await chart.ready
      const request = id => ({ sourceId: "sensors", question: { kind: "window-threshold", id, threshold: 8, quantifier: "any" } })
      const answers = []
      for (const id of ["window:0", "window:10"]) {
        const answer = await observeChartAnswer(chart, request(id), { pageSize: 1 })
        answers.push([answer.citations[0].cells[1], answer.threshold.exceeded, answer.threshold.window.sampleRange])
      }
      return answers
    } finally { chart.dispose() }
  })
  assert.deepEqual(crossings, [[5, true, { minimum: 0, maximum: 10 }], [5, false, { minimum: 5, maximum: 5 }]])
  await checkLiveWindowReading(page)
  await checkMovingBins(page)
  await checkContinuity(page)
  await checkMotionAnnotations(page)
  const snapshotRequest = JSON.parse(await readFile(new URL("../examples/snapshot-compile.json", import.meta.url), "utf8"))
  const bundle = execFileSync(resolve(compiler), ["compile"], {
    input: JSON.stringify({ ...snapshotRequest, spatialNavigation: true }), encoding: "utf8"
  })
  const epochs = await page.evaluate(async bundle => {
    const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
    const { mountSnapshot } = await import("@semiotic-experiment/snapshot")
    const { annotateChartAnswer, observeChartAnswer, verifyChartAnswer } = await import("@semiotic-experiment/communication")
    const element = document.querySelector("main")
    const live = await mountScatterplot(element, { data: [{ id: "native", x: 1, y: 2 }], animation: false })
    try {
      const { answer, applied } = await annotateChartAnswer(live, { sourceId: "scatter", question: { kind: "lookup", id: "native" } })
      const { captureLayout, layoutStability } = await (await import("@semiotic-experiment/static-host")).loadInteraction()
      const before = await captureLayout(live)
      await live.push({ id: "overlaid", x: 1, y: 2 })
      const after = await captureLayout(live, { pageSize: 1 })
      const change = layoutStability(before, after)
      if (after.coincident !== 1 || after.firstCoincidence?.[0] !== "native" || change.matched !== 1 || change.entered !== 1)
        throw Error("Scatter layout must count coincident readings without merging their identities")
      if (applied || answer.annotations.length !== 1) throw Error("Scatter without an annotation provider should return its answer and callout")
      if (live.annotationScene().status !== "unavailable") throw Error("A missing scatter provider must report unavailable")
    } finally { live.dispose() }
    const snapshot = await mountSnapshot(element, bundle)
    const request = { sourceId: "snapshot", question: { kind: "extreme", column: 1, operation: "max" } }
    try {
      const first = await observeChartAnswer(snapshot, request, { pageSize: 2 })
      const current = () => ({ id: request.sourceId, generation: snapshot.state().generation })
      const valid = verifyChartAnswer(first, snapshot.semanticScene(), current())
      await snapshot.replace(bundle)
      const obsolete = verifyChartAnswer(first, snapshot.semanticScene(), current())
      const next = await observeChartAnswer(snapshot, request)
      return { valid, obsolete, old: first.source, next: next.source, cited: next.citations[0].id }
    } finally { snapshot.dispose() }
  }, bundle)
  assert.ok(epochs.valid && !epochs.obsolete)
  assert.equal(epochs.old.revision, epochs.next.revision)
  assert.ok(epochs.next.generation > epochs.old.generation)
  assert.equal(epochs.cited, 4)
  console.log(browserEngine + " rendered the signed comparison, annotated the current source, retained notes on rejection, and removed stale callouts on commit.")
}, host, extras)

// The native layout table keeps node keys. Compare the actual plotted
// transfers separately, including a streamed arrival and a filtered replay.
async function checkProcessInk(page, binary) {
  const { nodes, edges } = nativeCharts.ProcessSankey
  const grouped = nodes.map((node, i) => ({ ...node, group: i === 2 ? "South" : node.id }))
  const extra = { id: "return", source: "West", target: "North", startTime: 5, endTime: 8, value: 6 }
  for (const plot of [{ width: 720, height: 288 }, { width: 263, height: 160 }]) {
    for (const stage of ["initial", "push", "filtered"]) {
      const input = stage === "filtered" ? edges.filter(e => e.value >= 4) : edges
      const source = { kind: "process", nodes: grouped, plot, edges: stage === "push" ? [...edges, extra] : input }
      if (stage === "filtered") source.theme = { version: 1, colors: { categorical: ["#3166a1", "#a65325", "#557640"] } }
      const { svg, semanticScene } = JSON.parse(execFileSync(binary, ["evidence"], { input: JSON.stringify(source) }))
      const agreement = await page.evaluate(async ({ source, input, extra, stage, svg }) => {
        const { mountProcess } = await import("@semiotic-experiment/chart-feeds")
        const { kind, ...request } = source
        const chart = await mountProcess(document.querySelector("aside"), { ...request, edges: input })
        try {
          if (stage === "push") chart.push({ edges: [extra] })
          const canvas = document.querySelector("aside canvas")
          const { width, height } = canvas
          const mounted = canvas.getContext("2d").getImageData(0, 0, width, height).data
          const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
          const root = doc.documentElement
          const ticks = Array.from(root.querySelectorAll('[data-axis="x"]'), node => node.textContent)
          const labels = Array.from(root.querySelectorAll('[data-axis="y"]'), node => node.textContent)
          root.querySelector("g").remove()
          root.setAttribute("viewBox", "0 0 " + source.plot.width + " " + source.plot.height)
          root.setAttribute("width", width)
          root.setAttribute("height", height)
          const image = new Image()
          image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(root))
          await image.decode()
          const ctx = document.createElement("canvas").getContext("2d")
          ctx.canvas.width = width
          ctx.canvas.height = height
          ctx.drawImage(image, 0, 0)
          const native = ctx.getImageData(0, 0, width, height).data
          let match = 0, total = 0
          for (let i = 0; i < mounted.length; i += 4) {
            const a = mounted[i + 3], b = native[i + 3]
            if (!a && !b) continue
            const delta = Math.max(...[0, 1, 2].map(j => Math.abs(mounted[i+j] - native[i+j])))
            match += Math.min(a, b) * (1 - delta / 255)
            total += Math.max(a, b)
          }
          const rows = chart.semanticScene().table.rows.filter(row => row.id.startsWith("node:"))
          return { score: match / total, ticks, labels, lanes: Object.fromEntries(rows.map(row =>
            [row.id.slice(5), [row.details.inventory, Boolean(row.shape)]])) }
        } finally { chart.dispose() }
      }, { source, input, extra, stage, svg })
      assert.ok(agreement.score >= .95, stage + " Process Sankey native vs Canvas " + agreement.score)
      assert.deepEqual(agreement.labels, nodes.map(n => n.id))
      assert.equal(+agreement.ticks[0], Math.min(...source.edges.map(e => e.startTime)))
      assert.equal(+agreement.ticks.at(-1), Math.max(...source.edges.map(e => e.endTime)))
      assert.deepEqual(agreement.lanes, Object.fromEntries(semanticScene.table.rows.map(row =>
        [row.id, [row.details.inventory, Boolean(row.shape)]])))
    }
  }
}
