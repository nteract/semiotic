import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { EXTERNAL_RUNTIME_PACKAGES } from "./lib/cold-consumer-measurement.mjs"
import { verifyNestedTheme } from "./theme-artifacts.test-helper.mjs"
import { externalizeSharedClientModulesPlugin, sharedStoreSelectorBindings } from "./lib/shared-client-modules.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"))

test("packed bridge checks follow invoked shared selectors through minified aliases", () => {
  const code = 'import { a as observe, b as select } from "./s.min.js"; observe(s => s.observations); select(s => s.selections)'
  assert.deepEqual([...sharedStoreSelectorBindings(code)], [["observations", "a"], ["selections", "b"]])
  assert.equal(sharedStoreSelectorBindings(code.replace("./s.min.js", "./unrelated.js")).size, 0)
  assert.equal(sharedStoreSelectorBindings('import { a as observe } from "./s.min.js"; local(s => s.observations)').size, 0)
  assert.equal(sharedStoreSelectorBindings('import { a as observe } from "./s.min.js"; observe(s => other.observations)').size, 0)
})

test("experimental bridge reads observation and selection from canonical packaged stores", () => {
  const code = readFileSync(resolve(root, "dist/semiotic-experimental-react-shared.module.min.js"), "utf8")
  const selectors = sharedStoreSelectorBindings(code)
  assert.ok(selectors.has("observations"))
  assert.ok(selectors.has("selections"))
  assert.notEqual(selectors.get("observations"), selectors.get("selections"))
})

for (const cjs of [false, true]) {
  test(`shared client resolver (${cjs ? "CJS" : "ESM"}) recognizes sibling imports without matching neighboring hooks`, () => {
    let resolveImport
    externalizeSharedClientModulesPlugin(cjs).setup({
      onResolve(_options, callback) { resolveImport = callback }
    })
    const read = (path, importer, kind = "import-statement") => resolveImport({
      path, importer: resolve(root, "src/components", importer), kind
    })
    const sibling = read("./ThemeStore", "store/useTheme.ts")
    assert.equal(sibling.external, true)
    assert.equal(read("../store/ThemeStore.ts", "stream/useFrame.ts").path, sibling.path)
    assert.equal(read("./useRealtimeCategoryColors", "charts/shared/useRealtimeFrameHandle.ts"), null)
    assert.equal(read("./store/useSelection", "semiotic-wordcloud.ts", "entry-point"), null)
    assert.equal(read("../../../../node_modules/other/CategoryColors", "charts/shared/hooks.ts"), null)
    assert.equal(read("./ThemeProvider", "semiotic.ts")?.external, cjs ? true : undefined)
    assert.equal(read("./CategoryColors", "semiotic.ts")?.external, cjs ? true : undefined)
    assert.equal(read("./store/categoryColorContext", "CategoryColors.tsx")?.external, cjs ? undefined : true)
    assert.equal(
      read("../../store/createStore", "charts/shared/chartSelectionUtils.ts")?.path,
      cjs ? undefined : "./s.min.js"
    )
    // Eager frame helpers share comparison without loading selection stores.
    for (const helper of ["shallowEqual", "useStableShallow"]) {
      assert.equal(
        read(`./${helper}`, "stream/StreamXYFrame.tsx")?.path,
        cjs ? undefined : "./t.min.js"
      )
    }
    assert.equal(
      read("./colorContrast", "charts/shared/colorPalettes.ts")?.path,
      cjs ? undefined : "./s.min.js"
    )
  })
}

for (const entry of [".", "./themes/react"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} (${target.conditions}) inherits nested themes across the public XY entry`, () => {
      const esm = target.file.endsWith(".module.min.js")
      const chartFile = resolve(root, pkg.exports["./xy"][esm ? "import" : "require"])
      exercise(target, `
        const { default: React } = await import("react")
        const { renderToStaticMarkup } = await import("react-dom/server")
        const charts = filename.endsWith(".module.min.js")
          ? await import(pathToFileURL(${JSON.stringify(chartFile)}).href)
          : createRequire(import.meta.url)(${JSON.stringify(chartFile)})
        const verify = ${verifyNestedTheme.toString()}
        verify(api, charts, React, renderToStaticMarkup, assert)
      `)
    })
  }
}

function targets(value, conditions = []) {
  if (typeof value === "string") {
    return /\.js$/.test(value)
      ? [{ file: value, conditions: conditions.join("/") }]
      : []
  }
  return Object.entries(value).flatMap(([condition, nested]) =>
    targets(nested, [...conditions, condition])
  )
}

function publicTargets(entry) {
  const unique = new Map()
  for (const target of targets(pkg.exports[entry])) {
    if (!unique.has(target.file)) unique.set(target.file, target)
  }
  return [...unique.values()]
}

// Run each actual entry in isolation, including the browser/edge ESM build.
// Browser ReactDOMServer can retain a MessagePort in Node; explicit child exit
// keeps this semantic check independent of that host-specific idle lifecycle.
function exercise(target, program, conditions = []) {
  const filename = resolve(root, target.file)
  assert.ok(
    existsSync(filename),
    `${target.file} is missing; run npm run dist:prod`
  )
  const source = `
    import { createRequire } from "node:module"
    import { pathToFileURL } from "node:url"
    import assert from "node:assert/strict"
    const filename = process.argv[1]
    const api = filename.endsWith(".module.min.js")
      ? await import(pathToFileURL(filename).href)
      : createRequire(import.meta.url)(filename)
    ${program}
    process.exit(0)
  `
  const result = spawnSync(
    process.execPath,
    [
      ...conditions.map((condition) => `--conditions=${condition}`),
      "--input-type=module", "-e", source, filename
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 15000
    }
  )
  assert.equal(
    result.status,
    0,
    `${target.file}: ${result.stderr || result.error || result.stdout}`
  )
}

// Named client-only React imports fail during ESM linking, even when the
// corresponding hook or context is only used inside an uncalled function.
// Exercise each core artifact separately so a failure reports every surface.
for (const [entry, exportedFunction] of [
  ["./ai/core", "describeChart"],
  ["./themes/core", "themeToCSS"],
  ["./utils/core", "resolveChartSize"],
  ["./recipes/core", "lineageDagLayout"],
  ["./atlas/core", "prepareNetworkAtlas"]
]) {
  test(`${entry} (react-server) imports its emitted ESM without client-only React exports`, () => {
    exercise({ file: pkg.exports[entry].import }, `
      assert.ok(Object.keys(api).length > 0)
      assert.equal(typeof api[${JSON.stringify(exportedFunction)}], "function")
    `, ["react-server"])
  })
}

for (const target of publicTargets("./ai")) {
  test(`interrogation (${target.conditions}) preserves pending queries and rejects replies from reset sessions`, () => {
    exercise(target, `
      const { JSDOM } = await import("jsdom")
      const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost" })
      globalThis.window = dom.window
      globalThis.document = dom.window.document
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const { act, renderHook } = await import("@testing-library/react")
      const pending = new Map()
      const { result, unmount } = renderHook(() => api.useChartInterrogation({
        data: [],
        onQuery: question => new Promise(resolve => pending.set(question, resolve))
      }))
      let first, second, current
      act(() => {
        first = result.current.ask("first")
        second = result.current.ask("second")
      })
      await act(async () => { pending.get("second")({ answer: "second answer" }); await second })
      assert.equal(result.current.loading, true)
      act(() => result.current.reset())
      assert.equal(result.current.loading, false)
      act(() => { current = result.current.ask("current") })
      await act(async () => {
        pending.get("first")({ answer: "stale answer", annotations: [{ id: "stale" }] })
        await first
      })
      assert.equal(result.current.loading, true)
      assert.deepEqual(result.current.history, [{ role: "user", text: "current" }])
      assert.deepEqual(result.current.annotations, [])
      await act(async () => { pending.get("current")({ answer: "current answer" }); await current })
      assert.equal(result.current.loading, false)
      assert.deepEqual(result.current.history.map(message => message.text), ["current", "current answer"])
      unmount()
      dom.window.close()
    `)
  })
}

for (const target of publicTargets("./wordcloud")) {
  test(`WordCloud (${target.conditions}) shares selection hooks, themes and category colors across entry points`, () => {
    exercise(target, `
      const { default: React } = await import("react")
      const { renderToStaticMarkup } = await import("react-dom/server")
      const { readFileSync } = await import("node:fs")
      const load = (name) => filename.endsWith(".module.min.js")
        ? import("./dist/" + name + ".module.min.js")
        : createRequire(import.meta.url)("./dist/" + name + ".min.js")
      const linked = await load("semiotic-ai")
      const common = await load("semiotic")
      assert.equal(api.useSelection, linked.useSelection)
      assert.equal(api.useSelectionActions, linked.useSelectionActions)
      const fixture = JSON.parse(readFileSync("src/components/wordcloud/wordCloud.fixture.json", "utf8"))
      const cloud = (extra = {}) => React.createElement(api.WordCloud, {
        ...fixture.options, layout: fixture.layout, ...extra
      })
      const themed = renderToStaticMarkup(React.createElement(common.ThemeProvider,
        { theme: { colors: { text: "#123456" } } }, cloud()))
      assert.match(themed, /data-word-id="care"[^>]*fill="#123456"/)
      const palette = renderToStaticMarkup(React.createElement(common.ThemeProvider,
        { theme: { colors: { categorical: ["#456789"] } } }, cloud({ colorBy: "text" })))
      assert.match(palette, /data-word-id="care"[^>]*fill="#456789"/)
      const colored = renderToStaticMarkup(React.createElement(common.CategoryColorProvider,
        { colors: { care: "#654321" } }, cloud({ colorBy: "text" })))
      assert.match(colored, /data-word-id="care"[^>]*fill="#654321"/)
    `)
  })
}

for (const target of publicTargets("./server")) {
  test(`server/node (${target.conditions}) shares the synchronous renderer and adds bounded rendering`, () => {
    exercise(target, `
      const node = filename.endsWith(".module.min.js")
        ? await import("semiotic/server/node")
        : createRequire(import.meta.url)("semiotic/server/node")
      const shared = Object.keys(api)
      assert.deepEqual(Object.keys(node).sort(), [...shared, "BoundedRenderError", "createBoundedRenderer"].sort())
      for (const name of shared) assert.equal(node[name], api[name], name)
      const props = {
        chartId: "bounded-bar", data: [{ category: "A", value: 7 }],
        categoryAccessor: "category", valueAccessor: "value"
      }
      const result = node.renderChartWithEvidence("BarChart", props)
      assert.equal(result.evidence.markCount, 1)
      assert.match(result.svg, /<svg/)
      const render = node.createBoundedRenderer({ maxMarks: 1 })
      assert.deepEqual(await render(JSON.stringify({ component: "BarChart", props })), result)
    `)
  })
}

for (const entry of ["./ai", "./ai/core", "./utils/core"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} (${target.conditions}) omits sparse data slots through public AI readers`, () => {
      exercise(target, `
        const datum = { category: "measured", value: 7 }
        const data = new Array(3)
        data[1] = datum
        if (api.profileData) {
          const profile = api.profileData(data)
          assert.equal(profile.rowCount, 1)
          assert.equal(profile.data[0], datum)
          const dense = [datum]
          assert.equal(api.profileData(dense).data, dense)
        }
        const props = { data, categoryAccessor: "category", valueAccessor: "value" }
        const denseProps = { ...props, data: [datum] }
        for (const read of [api.describeChart, api.buildNavigationTree, api.buildReaderGrounding]) {
          assert.deepEqual(read("BarChart", props), read("BarChart", denseProps))
        }
        for (const component of ["TreeDiagram", "Treemap", "CirclePack", "OrbitDiagram"]) {
          const leaf = { name: "measured", value: 7 }
          const children = new Array(3)
          children[0] = null
          children[2] = leaf
          const hierarchy = { name: "root", children }
          const tree = api.buildNavigationTree(component, { data: hierarchy })
          assert.match(tree.label, /1 leaf/)
          assert.match(tree.label, /leaf total 7/)
          assert.equal(tree.children[0].datum, hierarchy)
          assert.equal(tree.children[0].children[0].datum, leaf)
          assert.equal(children[0], null)
          const grounding = api.buildReaderGrounding(component, { data: hierarchy })
          assert.match(grounding.facts.text, /measured has value 7[.]/)
          assert.doesNotThrow(() => api.buildNavigationTree(component, { data: new Date() }))
        }
        const feature = { type: "Feature", id: "measured", properties: { value: 7 } }
        const mixedAreas = { areas: { type: "FeatureCollection", features: [null, , false, feature] } }
        const denseAreas = { areas: { type: "FeatureCollection", features: [feature] } }
        for (const read of [api.describeChart, api.buildNavigationTree, api.buildReaderGrounding]) {
          assert.deepEqual(read("ChoroplethMap", mixedAreas), read("ChoroplethMap", denseAreas))
          const route = { source: "A", target: "B", value: 7 }
          assert.deepEqual(
            read("DistanceCartogram", { lines: [null, , false, route] }),
            read("DistanceCartogram", { lines: [route] })
          )
        }
      `)
    })
  }
}

for (const target of publicTargets("./physics")) {
  test(`physics (${target.conditions}) retains small circles and boxes at segment floors (#1346)`, () => {
    exercise(target, `
      const engine = new api.BuiltInPhysicsEngineAdapter({ fixedDt: 1 / 60, restitution: 0 })
      engine.setColliders([{ id: "floor", shape: { type: "segment", x1: 0, y1: 140, x2: 300, y2: 140 } }])
      engine.spawn({ id: "circle", x: 70, y: 10, vy: 1600, shape: { type: "circle", radius: 2 } })
      engine.spawn({ id: "box", x: 150, y: 10, vy: 1600, shape: { type: "aabb", width: 20, height: 12 } })
      engine.settle(2000)
      const bodies = engine.readState()
      assert.deepEqual(bodies.map(body => body.sleeping), [true, true])
      assert.ok(Math.abs(bodies[0].y - 138.005) < 1e-6)
      assert.ok(Math.abs(bodies[1].y - 134.005) < 1e-6)
      engine.init({ gravity: { x: 0, y: 0 }, velocityDamping: 1, maxVelocity: 0, restitution: 0, friction: 0 })
      engine.setColliders([{ id: "box", shape: { type: "aabb", x: 0, y: 0, width: 2, height: 2 } }])
      engine.spawn({ id: "corner", x: -10, y: -10, vx: 2400, vy: 2400, shape: { type: "circle", radius: 2 } })
      engine.step()
      const corner = engine.readState()[0]
      assert.ok(Math.abs(corner.x - (-1 - (2 - 0.005) / Math.sqrt(2))) < 1e-6)
      assert.ok(Math.abs(corner.x - corner.y) < 1e-6)
    `)
  })
  test(`physics (${target.conditions}) preserves body collision flags in public state reads`, () => {
    exercise(target, `
      const engine = new api.BuiltInPhysicsEngineAdapter()
      const store = new api.PhysicsPipelineStore({ engine })
      store.spawnNow({ id: "satellite", x: 0, y: 0, shape: { type: "circle", radius: 2 }, bodyCollisions: false })
      store.spawnNow({ id: "default", x: 40, y: 0, shape: { type: "circle", radius: 2 } })
      assert.deepEqual(engine.readState().map(body => body.bodyCollisions), [false, true])
      const buffer = []
      assert.equal(store.readBodies(buffer), buffer)
      assert.deepEqual(buffer.map(body => body.bodyCollisions), [false, true])
      engine.restore(engine.snapshot())
      assert.equal(store.readBodies()[0].bodyCollisions, false)
    `)
  })
}

for (const entry of [
  "./utils/core",
  "./network",
  "./geo",
  "./ordinal",
  "./physics"
]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} rejects malformed numeric thresholds in the shipped artifact`, () => {
      exercise(
        target,
        `
        for (const threshold of [
          { gt: NaN }, { gt: "abc" }, { gte: NaN }, { lt: NaN }, { lte: NaN },
          { within: [0, NaN] }, { outside: [NaN, NaN] }
        ]) {
          assert.equal(api.matchesThreshold({ field: "v", ...threshold }, { v: 1 }, {}), false)
        }
        assert.equal(api.matchesThreshold({ field: "v", gt: 0 }, { v: 1 }, {}), true)
        assert.equal(api.matchesThreshold({ field: "v", within: [0, 2] }, { v: 1 }, {}), true)
      `
      )
    })
  }
}

for (const entry of ["./recipes", "./recipes/core"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} bounds interval sampling and discloses omitted recipe data (#1505)`, () => {
      exercise(target, `
        import { renderToStaticMarkup } from "react-dom/server"
        for (const step of [0, -1, NaN, Infinity]) {
          assert.deepEqual(api.activeCountOverDomain([], { domain: [0, 1], step }), [])
        }
        assert.deepEqual(api.activeCountOverDomain([{ start: 0, end: 0.3 }], {
          domain: [0, 0.3], step: 0.1
        }), [0, 0.1, 0.2, 0.3].map(value => ({ value, count: 1 })))
        const ctx = {
          dimensions: { plot: { x: 0, y: 0, width: 400, height: 100 } },
          theme: { semantic: {}, categorical: [] }, resolveColor: () => "blue"
        }
        const lanes = api.intervalLanesLayout({ ...ctx,
          data: Array.from({ length: 10 }, (_, i) => ({ lane: String(i), start: 0, end: 1 })),
          config: { laneAccessor: "lane", startAccessor: "start", endAccessor: "end", domain: [0, 1] }
        })
        assert.equal(lanes.nodes.length, 10)
        for (const node of lanes.nodes) {
          assert.ok(node.h > 0)
          assert.ok(node.y >= Number(node.group) * 10)
          assert.ok(node.y + node.h <= (Number(node.group) + 1) * 10)
        }
        const bullet = api.bulletLayout({ ...ctx,
          data: Array.from({ length: 4 }, (_, i) => ({ metric: String(i), actual: 60, target: 80, ranges: [100] })),
          config: { categoryAccessor: "metric", valueAccessor: "actual", targetAccessor: "target", rangesAccessor: "ranges" }
        })
        assert.equal(bullet.nodes.filter(n => n.group === "actual").length, 1)
        assert.match(renderToStaticMarkup(bullet.overlays), /1 of 4 rows shown/)
        const waffle = api.waffleLayout({ ...ctx,
          data: [{ cat: "A", value: 100 }, { cat: "B", value: 0.001 }],
          config: { rows: 2, columns: 2, categoryAccessor: "cat", valueAccessor: "value" }
        })
        assert.equal(waffle.nodes.length, 4)
        assert.match(renderToStaticMarkup(waffle.overlays), /1 of 2 categories shown/)
        const invalidEmpty = api.waffleLayout({ ...ctx, data: [], config: { rows: 0 } })
        assert.equal(invalidEmpty.nodes.length, 0)
        assert.match(renderToStaticMarkup(invalidEmpty.overlays), /0 of 0 rows shown/)
        assert.match(renderToStaticMarkup(invalidEmpty.overlays), /positive integer dimensions/)
        assert.equal(api.waffleLayout({ ...ctx, data: [], config: {} }).overlays, null)
      `)
    })
    test(`${entry} ${target.conditions} retains geographic cells and lazy region attributes`, () => {
      exercise(
        target,
        `
      const points = [
        { id: "city", name: "Corner City", kind: "city", lon: 0.5, lat: 0.5 },
        { id: "monument", name: "Middle Monument", kind: "monument", lon: 0, lat: 0 }
      ]
      const config = { center: { lon: 0, lat: 0 }, gridSize: 3 }
      const tiles = api.selectIsometricLandmarks(points, config)
      assert.equal(tiles[2].landmark.id, "city")
      assert.equal(tiles[4].landmark.id, "monument")
      assert.deepEqual(api.selectIsometricLandmarks([...points].reverse(), config), tiles)
      let calls = 0
      const attributes = context => {
        calls++
        return { bodyId: context.body.id, primitive: "spoofed" }
      }
      for (const [factory, primitive] of [
        ["membraneRegion", "membrane"], ["chargeGateRegion", "chargeGate"],
        ["routeSurfaceRegion", "routeSurface"], ["pressureFieldRegion", "pressureField"],
        ["capacitatedRegion", "capacitatedSensor"], ["portalRegion", "portal"],
        ["absorbRegion", "absorb"], ["forceFieldRegion", "forceField"]
      ]) {
        const options = { id: "gate", x: 50, y: 50, width: 80, height: 80, cost: 1, capacity: 2 }
        const before = calls
        const region = api[factory]({ ...options, attributes })
        assert.equal(calls, before)
        assert.equal(typeof region.attributes, "function")
        const resolved = region.attributes({ body: { id: "parcel" }, region, regionState: {} })
        assert.equal(resolved.primitive, primitive)
        assert.equal(resolved.bodyId, "parcel")
        assert.equal(calls, before + 1)
        assert.equal(api[factory]({ ...options, attributes: { primitive: "spoofed" } }).attributes.primitive, primitive)
      }
    `
      )
    })
  }
}

for (const entry of ["./server", "./server/node", "./server/edge"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} exports shape-correct segment floor contacts (#1346)`, () => {
      exercise(target, `
        const { svg, evidence } = api.renderChartWithEvidence("PhysicsCustomChart", {
          data: [{ id: "circle" }, { id: "box" }], width: 300, height: 180,
          layout: () => ({
            bodies: [
              { id: "circle", x: 70, y: 10, vy: 1600, shape: { type: "circle", radius: 2 } },
              { id: "box", x: 150, y: 10, vy: 1600, shape: { type: "aabb", width: 20, height: 12 } }
            ],
            colliders: [{ id: "floor", shape: { type: "segment", x1: 0, y1: 140, x2: 300, y2: 140 } }],
            config: { fixedDt: 1 / 60, kernel: { restitution: 0 } },
            bodyStyle: { fill: "#123456" }
          })
        })
        assert.equal(evidence.markCount, 2)
        assert.equal(evidence.empty, false)
        assert.doesNotMatch(svg, /NaN|Infinity/)
        const marks = [...svg.matchAll(/<(circle|rect)\\b[^>]*fill="#123456"[^>]*>/g)]
        assert.equal(marks.length, 2)
        for (const [tag, kind] of marks) {
          const attr = name => Number(tag.match(new RegExp(' ' + name + '="([^"]+)"'))?.[1])
          const bottom = kind === "circle" ? attr("cy") + attr("r") : attr("y") + attr("height")
          assert.ok(Math.abs(bottom - 140.005) < 1e-6, tag)
        }
      `)
    })
    test(`${entry} ${target.conditions} preserves dense cyclic Sankey flows (#1334)`, () => {
      exercise(target, `
        const nodes = Array.from({ length: 12 }, (_, i) => ({ id: "N" + i }))
        const edges = nodes.flatMap(({ id: source }) => nodes.filter(({ id }) => id !== source)
          .map(({ id: target }) => ({ source, target, value: 1 })))
        for (const orientation of ["horizontal", "vertical"]) {
          const { svg, evidence } = api.renderChartWithEvidence("SankeyDiagram", {
            nodes, edges, orientation, width: 600, height: 400, showLabels: false
          })
          assert.equal(evidence.nodeCount, 12)
          assert.equal(evidence.edgeCount, 132)
          assert.equal(evidence.empty, false)
          assert.doesNotMatch(svg, /NaN|Infinity/)
          const paths = [...svg.matchAll(/<path\\b[^>]* d="([^"]+)"/g)]
          assert.equal(paths.length, 132)
          assert.equal(paths.filter(([, d]) => d.includes("A")).length, 66)
        }
      `)
    })
    test(`${entry} ${target.conditions} exports recipe omissions and small-lane geometry (#1505)`, () => {
      exercise(target, `
        const recipes = createRequire(import.meta.url)("./dist/semiotic-recipes.min.js")
        for (const [component, layout, data, layoutConfig, count, note] of [
          ["OrdinalCustomChart", recipes.bulletLayout,
            Array.from({ length: 4 }, (_, i) => ({ metric: String(i), actual: 60, target: 80, ranges: [100] })),
            { categoryAccessor: "metric", valueAccessor: "actual", targetAccessor: "target", rangesAccessor: "ranges" },
            9, "3 of 4 rows shown"],
          ["XYCustomChart", recipes.waffleLayout,
            [{ cat: "A", value: 100 }, { cat: "B", value: 0.001 }],
            { rows: 2, columns: 2, categoryAccessor: "cat", valueAccessor: "value" },
            4, "1 of 2 categories shown"],
          ["XYCustomChart", recipes.waffleLayout,
            [{ cat: "Empty", value: 0 }],
            { rows: 2, columns: 2, categoryAccessor: "cat", valueAccessor: "value" },
            0, "0 of 1 categories shown"],
          ["XYCustomChart", recipes.waffleLayout, [], { rows: 0, columns: 2 },
            0, "0 of 0 rows shown"],
          ["OrdinalCustomChart", recipes.bulletLayout,
            [{ metric: "Empty", actual: 0, target: 0, ranges: [] }],
            { categoryAccessor: "metric", valueAccessor: "actual", targetAccessor: "target", rangesAccessor: "ranges" },
            0, "0 of 1 rows shown"],
          ["OrdinalCustomChart", recipes.intervalLanesLayout,
            Array.from({ length: 20 }, (_, i) => ({ lane: String(i), start: 0, end: 1 })),
            { laneAccessor: "lane", startAccessor: "start", endAccessor: "end", domain: [0, 1] },
            20, "0.2"]
        ]) {
          let nodes
          const result = api.renderChartWithEvidence(component, {
            data, layoutConfig, width: 440, height: 220, margin: 20,
            categoryAccessor: layoutConfig.laneAccessor || "metric", valueAccessor: "actual",
            layout: ctx => { const result = layout(ctx); nodes = result.nodes; return result }
          })
          assert.equal(result.evidence.markCount, count)
          assert.equal(result.evidence.empty, count === 0)
          assert.ok(result.svg.includes(note))
          assert.doesNotMatch(result.svg, /NaN|Infinity/)
          for (const node of nodes) assert.ok(node.h > 0 && node.w > 0)
        }
      `)
    })
    test(`${entry} ${target.conditions} preserves recipe geometry and static callback boundaries`, () => {
      exercise(target, `
        const recipes = createRequire(import.meta.url)("./dist/semiotic-recipes.min.js")
        const points = [
          { id: "city", name: "Corner City", kind: "city", lon: 0.5, lat: 0.5 },
          { id: "monument", name: "Middle Monument", kind: "monument", lon: 0, lat: 0 }
        ]
        let nodes
        const { svg, evidence } = api.renderChartWithEvidence("GeoCustomChart", {
          points, width: 500, height: 280, margin: 20,
          layoutConfig: { center: { lon: 0, lat: 0 }, gridSize: 3 },
          layout: context => {
            const result = recipes.isometricLandmarkLayout(context)
            nodes = result.nodes
            return result
          }
        })
        const city = nodes.find(node => node.datum.id === "city")
        const monument = nodes.find(node => node.datum.id === "monument")
        assert.equal(city.datum.cellId, "tile-0-2")
        assert.equal(monument.datum.cellId, "tile-1-1")
        assert.equal(city.centroid[0] - monument.centroid[0], 80)
        assert.equal(city.centroid[1], monument.centroid[1])
        assert.equal(evidence.markCount, 9)
        assert.equal(evidence.empty, false)
        assert.ok(svg.includes(city.pathData))
        assert.ok(svg.includes(monument.pathData))
        assert.ok(svg.includes(">CORNER CITY</text>"))
        assert.doesNotMatch(svg, /NaN|Infinity/)

        // Static physics snapshots paint region/body geometry without running
        // live region-entry callbacks. Keep this boundary explicit.
        let calls = 0
        const region = recipes.chargeGateRegion({
          id: "gate", x: 100, y: 100, width: 80, height: 80,
          attributes: () => { calls++; return { parcel: "static" } }
        })
        const snapshot = api.renderChartWithEvidence("PhysicsCustomChart", {
          data: [{ id: "parcel" }], width: 300, height: 240,
          layout: () => ({
            bodies: [{ id: "parcel", x: 100, y: 100, shape: { type: "circle", radius: 5 } }],
            regionEffects: [region],
            config: { kernel: { gravity: { x: 0, y: 0 } }, settleStepLimit: 2 }
          })
        })
        assert.equal(snapshot.evidence.markCount, 1)
        assert.ok(snapshot.svg.includes('<circle'))
        assert.equal(calls, 0)
      `)
    })
    test(`${entry} ${target.conditions} keeps small plots finite and empty time snapshots deterministic`, () => {
      exercise(target, `
        for (const [component, props] of [
          ["LineChart", { data: [{ x: 0, y: 1 }, { x: 1, y: 2 }] }],
          ["BarChart", { data: [{ category: "A", value: 2 }] }],
          ["SankeyDiagram", { edges: [{ source: "a", target: "b", value: 2 }] }],
          ["ProportionalSymbolMap", { points: [{ lon: 0, lat: 0 }, { lon: 1, lat: 1 }] }]
        ]) {
          const { svg, evidence } = api.renderChartWithEvidence(component, {
            ...props, width: 30, height: 20, showLegend: false,
            margin: { top: 50, right: 50, bottom: 50, left: 50 }
          })
          assert.doesNotMatch(svg, /NaN|Infinity/)
          assert.doesNotMatch(svg, /(?:width|height|r|rx|ry)="-/)
          assert.equal(evidence.plot.width, 1)
          assert.equal(evidence.plot.height, 1)
          assert.ok(evidence.markCount > 0)
        }
        for (const component of ["LineChart", "RealtimeLineChart"]) {
          // Caller IDs retain byte-identical exports; default instance IDs
          // and their independent scene digest are covered below.
          const props = { data: [], xScaleType: "time", chartId: "empty-time-chart" }
          Date.now = () => Date.UTC(2025, 0, 1)
          const first = api.renderChartWithEvidence(component, props)
          Date.now = () => Date.UTC(2026, 8, 25)
          const second = api.renderChartWithEvidence(component, props)
          assert.equal(first.evidence.empty, true)
          assert.deepEqual(first.evidence.xDomain, [0, 86400000])
          assert.deepEqual(second, first)
        }
      `)
    })
    test(`${entry} ${target.conditions} renders identical input to identical SVG across interleaved renders`, () => {
      exercise(target, `
        const props = {
          data: [{ x: 0, y: 1 }, { x: 1, y: 2 }],
          width: 320, height: 240
        }
        const first = api.renderChartWithEvidence("AreaChart", props)
        api.renderChart("BarChart", {
          data: [{ category: "A", value: 4 }]
        })
        const second = api.renderChartWithEvidence("AreaChart", props)
        assert.equal(second.svg, first.svg)
        assert.equal(second.evidence.sceneHash, first.evidence.sceneHash)
        assert.equal(second.evidence.inputHash, first.evidence.inputHash)
      `)
    })
    test(`${entry} ${target.conditions} paints valid source semantics through the shipped renderer`, () => {
      exercise(
        target,
        `
        const props = {
          data: [{ category: "A", value: 1 }, { category: "B", value: 2 }], width: 300, height: 220,
          styleRules: [{ style: { fill: "#008a71" } }, { when: { field: "value", gt: NaN }, style: { fill: "#fa1234" } }]
        }
        const { svg, evidence } = api.renderChartWithEvidence("BarChart", props)
        assert.equal(evidence.markCount, 2)
        assert.equal(evidence.empty, false)
        assert.equal((svg.match(/fill="#008a71"/g) || []).length, 2)
        assert.equal(svg.includes("#fa1234"), false)
        assert.doesNotMatch(svg, /NaN|Infinity/)
      `
      )
    })
    test(`${entry} ${target.conditions} retains geo chrome and evidence for empty and populated scenes`, () => {
      exercise(
        target,
        `
        const { createElement } = await import("react")
        for (const points of [[], [{ lon: 5, lat: 5 }]]) {
          const { svg, evidence } = api.renderChartWithEvidence("GeoCustomChart", {
            points, width: 400, height: 300,
            title: "Geo title", description: "Geo description",
            annotations: [{ type: "label", x: 20, y: 30, label: "Pinned" }],
            layout: (ctx) => ({
              nodes: ctx.points.map(datum => ({
                type: "geoarea", pathData: "M0,0h10v10h-10Z",
                centroid: [5, 5], bounds: [[0, 0], [10, 10]], screenArea: 100,
                datum, style: { fill: "#125678" }
              })),
              overlays: createElement("text", { "data-layer": "overlay" }, "Layout overlay")
            }),
            frameProps: {
              projectionExtent: [[0, 0], [10, 10]],
              backgroundGraphics: createElement("text", { "data-layer": "background" }, "Behind"),
              foregroundGraphics: createElement("text", { "data-layer": "foreground" }, "Above"),
              legend: createElement("text", null, "Map legend")
            }
          })
          assert.equal(evidence.markCount, points.length)
          assert.equal(evidence.empty, points.length === 0)
          assert.equal(evidence.annotationCount, 1)
          assert.equal(evidence.legendItems, 1)
          assert.equal(evidence.ariaLabel, "Geo description")
          assert.equal((svg.match(/fill="#125678"/g) || []).length, points.length)
          assert.match(svg, new RegExp("<title[^>]*>Geo title</title>"))
          assert.match(svg, new RegExp("<desc[^>]*>Geo description</desc>"))
          assert.match(svg, /Map legend/)
          const layers = ['data-layer="background"', ...(points.length ? ['fill="#125678"'] : []),
            "Pinned", 'data-layer="foreground"', 'data-layer="overlay"']
          let previous = -1
          for (const layer of layers) {
            const position = svg.indexOf(layer)
            assert.ok(position > previous, layer + " must be painted in scene order")
            previous = position
          }
          assert.doesNotMatch(svg, /NaN|Infinity/)
        }
      `
      )
    })
  }
}

for (const entry of ["./ai", "./ai/core"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} suggests a value tile and gauge for an aggregate without intent`, () => {
      exercise(target, `
        const result = api.suggestStreamCharts({ fields: [{ name: "total", kind: "numeric" }], shape: "aggregate" })
        assert.deepEqual(result.rankingIntents, ["part-to-whole"])
        assert.deepEqual(result.suggestions.map(({ component, score }) => [component, score]), [["BigNumber", 5], ["GaugeChart", 2.5]])
        assert.deepEqual(result.warnings, [])
        assert.ok(!result.excluded.some(({ component }) => component === "BigNumber" || component === "GaugeChart"))
        for (const schema of [
          { fields: [{ name: "total", kind: "numeric" }] },
          { fields: [{ name: "total", kind: "numeric" }], shape: "aggregate" }
        ]) {
          const dashboard = api.suggestStreamDashboard(schema)
          assert.ok(dashboard.panels.some(({ suggestion }) => suggestion.component === "BigNumber"))
          assert.deepEqual(dashboard.intentsCovered, ["part-to-whole"])
          assert.deepEqual(dashboard.warnings, [])
        }
      `)
    })
  }

  test(`${entry} suggestCharts consumer preserves temporal suggestions without network renderer initialization`, async () => {
    const filename = resolve(root, pkg.exports[entry].import)
    assert.ok(existsSync(filename), `${filename} is missing; run npm run dist:prod`)
    const result = await build({
      stdin: {
        contents: `export { suggestCharts } from ${JSON.stringify(filename)}`,
        resolveDir: root
      },
      bundle: true,
      write: false,
      minify: true,
      format: "cjs",
      platform: "browser",
      target: "es2022",
      external: EXTERNAL_RUNTIME_PACKAGES,
      logLevel: "silent"
    })
    const code = result.outputFiles[0].text
    // Network capability metadata must not keep the frame's React initializer
    // alive merely because both occupy the same published shared chunk. The
    // frame is named through a pure `withDisplayName(frame, "…")` initializer,
    // so a retained frame leaves its name as that call's final argument.
    assert.doesNotMatch(
      code,
      /\.displayName\s*=\s*["']StreamNetworkFrame["']|["']StreamNetworkFrame["']\s*\)/
    )
    const program = `${code}
      const assert = require("node:assert/strict")
      for (const [startTime, endTime, domain] of [
        ["12", "14", [12, 14]],
        ["2026-01-01T12:00", "2026-01-01T18:00", ["2026-01-01T12:00:00.000Z", "2026-01-01T18:00:00.000Z"]]
      ]) {
        const suggestions = module.exports.suggestCharts([], {
          allow: ["ProcessSankey"], includeVariants: false,
          rawInput: {
            nodes: [{ id: "a" }, { id: "b" }],
            edges: [{ source: "a", target: "b", value: 2, startTime, endTime }]
          }
        })
        assert.equal(suggestions.length, 1)
        assert.equal(suggestions[0].component, "ProcessSankey")
        assert.deepEqual(suggestions[0].props.domain, domain)
      }
      process.exit(0)
    `
    const execution = spawnSync(process.execPath, ["--input-type=commonjs"], {
      cwd: root,
      input: program,
      encoding: "utf8",
      timeout: 15000
    })
    assert.equal(execution.status, 0, execution.stderr || execution.error || execution.stdout)
  })
}

for (const entry of ["./recipes", "./recipes/core"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} fits pre-positioned networks and preserves raw callbacks (#1503)`, () => {
      exercise(target, `
        const nodes = [
          { id: "root", label: "Root", x: -1000, y: -100, width: 120, height: 40, data: { label: "Nested" } },
          { id: "leaf", label: "Leaf", x: 1000, y: 900, width: 240, height: 80 }
        ]
        const edge = { source: "root", target: "leaf" }
        for (const layout of [api.flextreeLayout, api.dagreLayout]) {
          const called = []
          const ctx = {
            nodes: nodes.map(data => ({ id: data.id, data })), edges: [{ ...edge, data: edge }],
            config: { labelAccessor: datum => { called.push(datum); return datum.label } },
            dimensions: { plot: { x: 30, y: 20, width: 300, height: 180 } },
            theme: { semantic: {} }, resolveColor: () => "blue"
          }
          const scene = layout(ctx)
          assert.deepEqual(called, nodes)
          assert.equal(called[0], nodes[0])
          assert.deepEqual(scene.labels.map(label => label.text), ["Root", "Leaf"])
          scene.sceneNodes.forEach((node, i) => {
            assert.equal(node.datum, nodes[i])
            assert.ok(node.x >= 30 && node.x + node.w <= 330)
            assert.ok(node.y >= 20 && node.y + node.h <= 200)
          })
          assert.equal(scene.sceneEdges[0].datum, edge)
          const authored = layout({ ...ctx, config: { fit: "none" } }).sceneNodes[0]
          assert.equal(authored.x, -1060)
          assert.equal(authored.y, -120)
          const composed = { ...ctx, config: { fit: "none" },
            nodes: nodes.map(data => ({ ...data, createdByFrame: true, data: { id: data.id, label: data.label } })),
            edges: [{ ...edge, data: edge, points: [{ x: -1000, y: -80 }, { x: -1500, y: 500 }, { x: 1000, y: 860 }] }]
          }
          const composedScene = layout(composed)
          assert.equal(composedScene.sceneNodes[0].w, 120)
          assert.equal(composedScene.sceneNodes[0].h, 40)
          assert.equal(composedScene.sceneNodes[0].datum, composed.nodes[0].data)
          if (layout === api.dagreLayout) {
            assert.equal(composedScene.sceneEdges[0].pathD, "M-1000,-80 L -1500,500 L 1000,860")
            const fitted = layout({ ...composed, config: {} }).sceneEdges[0].pathD
            const points = fitted.match(/-?[0-9]+(?:[.][0-9]+)?/g).map(Number)
            for (let i = 0; i < points.length; i += 2) {
              assert.ok(points[i] >= 30 && points[i] <= 330)
              assert.ok(points[i + 1] >= 20 && points[i + 1] <= 200)
            }
          }
        }
      `)
    })
  }
}

for (const entry of ["./server", "./server/node", "./server/edge"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} renders fitted network recipes with evidence (#1503)`, () => {
      exercise(target, `
        const recipes = createRequire(import.meta.url)("./dist/semiotic-recipes.min.js")
        for (const layout of [recipes.flextreeLayout, recipes.dagreLayout]) {
          const result = api.renderChartWithEvidence("NetworkCustomChart", {
            nodes: [
              { id: "root", label: "Root", x: -1000, y: -100, width: 120, height: 40 },
              { id: "leaf", label: "Leaf", x: 1000, y: 900, width: 240, height: 80 }
            ], edges: [{ source: "root", target: "leaf" }],
            width: 400, height: 240, margin: 20, title: "Fitted tree",
            layoutConfig: { labelAccessor: datum => datum.label }, layout
          })
          assert.equal(result.evidence.empty, false)
          assert.ok(result.evidence.markCount >= 2)
          assert.ok(result.svg.includes(">Root</text>"))
          assert.ok(result.svg.includes(">Leaf</text>"))
          assert.doesNotMatch(result.svg, /NaN|Infinity|undefined/)
          let scene
          const composed = api.renderChartWithEvidence("NetworkCustomChart", {
            nodes: [{ id: "root", label: "Root" }, { id: "leaf", label: "Leaf" }],
            edges: [{ source: "root", target: "leaf" }],
            width: 400, height: 240, margin: 20,
            layoutConfig: { labelAccessor: "label" },
            layout: ctx => {
              ctx.nodes.forEach((node, i) => Object.assign(node, { x: i * 200, y: i * 100, width: 120, height: 40 }))
              ctx.edges[0].points = [{ x: 0, y: 20 }, { x: -200, y: 50 }, { x: 200, y: 80 }]
              scene = layout(ctx)
              return scene
            }
          })
          assert.equal(composed.evidence.empty, false)
          assert.ok(composed.evidence.markCount >= 2)
          assert.ok(Math.abs(scene.sceneNodes[0].w / scene.sceneNodes[0].h - 3) < 1e-12)
          assert.equal(scene.sceneNodes[0].datum.label, "Root")
          assert.ok(composed.svg.includes(scene.sceneEdges[0].pathD))
          assert.doesNotMatch(composed.svg, /NaN|Infinity|undefined/)
        }
      `)
    })
  }
}

test("recipe selection hook shares the network provider context without loading theme utilities", async () => {
  const recipes = await import("semiotic/recipes/react")
  const network = await import("semiotic/network")
  const anchor = await import("../dist/semiotic-client-selection.module.min.js")
  const shared = await import("../dist/semiotic-client-shared.module.min.js")
  const hook = recipes.useCustomLayoutSelection
  assert.equal(typeof hook, "function")
  assert.equal(hook, network.useCustomLayoutSelection)
  assert.equal(hook, shared.useCustomLayoutSelection)
  // The internal chunk can shorten its export names. Both public paths must
  // still re-export the actual hook owned by this lightweight selection module.
  assert.ok(Object.values(anchor).includes(hook))
  const source = readFileSync(resolve(root, "dist/semiotic-recipes-react.module.min.js"), "utf8")
  assert.doesNotMatch(source, /semiotic-client-shared/)
})

for (const entry of ["./recipes", "./recipes/core"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} fits and directs lineage cycles (#1508)`, () => {
      exercise(target, `
        const { renderToStaticMarkup } = await import("react-dom/server")
        const nodes = [{ id: "a", x: -1, y: 0 }, { id: "b", x: 0, y: 1 }, { id: "c", x: 1, y: 2 }]
        const edges = [{ source: "a", target: "b" }, { source: "c", target: "a" }, { source: "c", target: "c" }]
        const plot = { x: 10, y: 20, width: 500, height: 300 }
        const ctx = {
          nodes: nodes.map(data => ({ ...data, data })), edges: edges.map(data => ({ ...data, data })),
          dimensions: { plot }, theme: { semantic: {} }, resolveColor: () => "blue", config: {}
        }
        const fit = api.createLineageDagFit(nodes, plot)
        const scene = api.lineageDagLayout(ctx)
        scene.sceneNodes.forEach((node, i) => {
          assert.equal(node.datum, nodes[i])
          assert.equal(node.x, fit.nodeBounds(nodes[i]).x)
          assert.equal(node.y, fit.nodeBounds(nodes[i]).y)
          assert.ok(node.x >= 10 && node.x + node.w <= 510)
          assert.ok(node.y >= 20 && node.y + node.h <= 320)
          const logical = fit.invert(node.x + node.w / 2, node.y + node.h / 2)
          assert.equal(logical.layer, nodes[i].x)
          assert.equal(logical.row, nodes[i].y)
        })
        assert.equal(scene.sceneEdges.length, 3)
        assert.equal(scene.sceneEdges[1].style.strokeDasharray, "5 4")
        assert.equal(scene.sceneEdges[2].style.strokeDasharray, "5 4")
        assert.equal((renderToStaticMarkup(scene.overlays).match(/recipe-edge-arrow/g) || []).length, 3)
        const dagre = api.dagreLayout({ ...ctx, nodes: [
          { id: "a", data: { x: 100, y: 100, width: 100, height: 40 } },
          { id: "b", data: { x: 300, y: 300, width: 100, height: 40 } }
        ], edges: [ctx.edges[0]], config: { fit: "none" } })
        assert.equal(dagre.sceneEdges[0].x1, 120)
        assert.equal(dagre.sceneEdges[0].x2, 280)
        assert.match(renderToStaticMarkup(dagre.overlays), /recipe-edge-arrow/)
      `)
    })
  }
}

for (const entry of ["./server", "./server/node", "./server/edge"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} retains directed recipe marks and dash styles in static evidence (#1508)`, () => {
      exercise(target, `
        const recipes = createRequire(import.meta.url)("./dist/semiotic-recipes.min.js")
        for (const layout of [recipes.lineageDagLayout, recipes.dagreLayout]) {
          let scene
          const nodes = [{ id: "a", x: -1, y: 0, label: "Source" }, { id: "b", x: 1, y: 2, label: "Sink" }]
          const result = api.renderChartWithEvidence("NetworkCustomChart", {
            nodes, edges: [{ source: "a", target: "b" }, { source: "b", target: "a" }],
            width: 500, height: 300, margin: 20, title: "Directed lineage",
            layout: ctx => { scene = layout(ctx); return scene }
          })
          assert.equal(scene.sceneNodes.length, 2)
          assert.equal(scene.sceneEdges.length, 2)
          assert.equal(scene.sceneNodes[0].datum.label, "Source")
          assert.equal(result.evidence.empty, false)
          assert.equal((result.svg.match(/recipe-edge-arrow/g) || []).length, 2)
          assert.doesNotMatch(result.svg, /NaN|Infinity/)
          if (layout === recipes.lineageDagLayout) {
            assert.match(result.svg, /stroke-dasharray="5 4"/)
            assert.match(result.svg, /stroke-linecap="round"/)
          }
        }
      `)
    })
  }
}

for (const target of publicTargets("./experimental")) {
  test(`experimental ${target.conditions} exposes the strict Plot adapter with consistent results`, () => {
    exercise(target, `
      assert.equal(typeof api.unstable_fromObservablePlotResult, "function")
      const spec = {
        marks: [{ type: "dot", data: [{ x: 1, y: 2 }], options: { x: "x", y: "y" } }]
      }
      const options = { createdAt: "2026-01-01T00:00:00.000Z" }
      const result = api.unstable_fromObservablePlotResult(spec, options)
      assert.equal(result.status, "success")
      assert.equal(result.config.component, "Scatterplot")
      const cjs = createRequire(import.meta.url)("./dist/semiotic-experimental.min.js")
      assert.deepEqual(result, cjs.unstable_fromObservablePlotResult(spec, options))
      assert.equal(api.unstable_fromObservablePlotResult({ ...spec, facet: {} }).status, "refused")
    `)
  })
  test(`experimental ${target.conditions} preserves SVG path bounds and hit regions (#1509)`, () => {
    exercise(target, `
      const items = [
        { kind: "path", d: "M0 100 A50 50 0 01100 100Z", datum: { name: "arc" } },
        { kind: "path", d: "m10 20h80v50h-80z", datum: { name: "bar" } }
      ]
      const cfg = api.unstable_fromGofishIR({ ir: "gofish-display-list", irVersion: 0, viewport: { w: 200, h: 200 }, items })
      const scene = cfg.networkLayout({})
      assert.equal(scene.sceneNodes.length, 2)
      assert.deepEqual(scene.sceneNodes.map(({ x, y, w, h }) => [x, y, w, h]), [[0, 50, 100, 50], [10, 20, 80, 50]])
      scene.sceneNodes.forEach((node, i) => {
        assert.equal(node.datum, items[i].datum)
        assert.equal(node._hitPath.pathD, items[i].d)
        assert.deepEqual(node._hitPath.transform, [0, 0, 1, 1])
      })
    `)
  })
}

for (const entry of ["./server", "./server/node", "./server/edge"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} ${target.conditions} renders precise GoFish geometry and unfolded bump ribbons (#1509)`, () => {
      exercise(target, `
        const experimental = createRequire(import.meta.url)("./dist/semiotic-experimental.min.js")
        const cfg = experimental.unstable_fromGofishIR({
          ir: "gofish-display-list", irVersion: 0, viewport: { w: 200, h: 200 },
          items: [{ kind: "path", d: "M0 100 A50 50 0 0 1 100 100Z", datum: { id: "arc" } }]
        })
        let scene
        const gofish = api.renderChartWithEvidence("NetworkCustomChart", {
          nodes: cfg.nodes, edges: [], width: 200, height: 200, margin: 0,
          layout: ctx => { scene = cfg.networkLayout(ctx); return scene }
        })
        assert.equal(gofish.evidence.markCount, 1)
        assert.equal(gofish.evidence.empty, false)
        assert.deepEqual(scene.sceneNodes.map(({ x, y, w, h }) => [x, y, w, h]), [[0, 50, 100, 50]])
        assert.match(gofish.svg, /M0 100 A50 50 0 0 1 100 100Z/)
        const data = Array.from({ length: 4 }, (_, period) => ["A", "B", "C"].map((team, i) => ({
          team, period, value: period % 2 ? 30 + 30 * i : 90 - 30 * i
        }))).flat()
        for (const curve of ["smooth", "linear"]) {
          const result = api.renderChartWithEvidence("BumpChart", {
            data, width: 220, height: 420, margin: { left: 20, right: 20, top: 40, bottom: 20 },
            xAccessor: "period", yAccessor: "value", lineBy: "team", ribbon: true, ribbonSizeRange: [36, 36],
            curve, showAxes: false, showLabels: false, showPoints: false, showLegend: false, color: "#ff5500"
          })
          assert.equal(result.evidence.markCount, 3)
          assert.equal(result.evidence.empty, false)
          const paths = [...result.svg.matchAll(/<path[^>]*d="([^"]+)"[^>]*fill="#ff5500"/g)]
          assert.equal(paths.length, 3)
          for (const [, d] of paths) {
            const values = d.match(/[-+]?[0-9]*[.]?[0-9]+(?:e[-+]?[0-9]+)?/gi).map(Number)
            assert.equal(values.length, 148)
            const top = values.filter((_, i) => i % 2 === 0).slice(0, 37)
            const bottom = values.filter((_, i) => i % 2 === 0).slice(37).reverse()
            for (const boundary of [top, bottom]) for (let i = 1; i < boundary.length; i++) {
              assert.ok(boundary[i] > boundary[i - 1], "No reversed or retraced ribbon sections")
            }
          }
        }
      `)
    })
  }
}

for (const target of publicTargets("./themes/react")) {
  test(`public theme facades (${target.conditions}) share providers and reach family chart readers`, () => {
    const condition = target.file.endsWith(".module.min.js") ? "import" : "require"
    const paths = [".", "./utils", "./line", "./xy"].map((entry) =>
      resolve(root, pkg.exports[entry][condition])
    )
    exercise(target, `
      const { default: React } = await import("react")
      const { renderToStaticMarkup } = await import("react-dom/server")
      const load = async (file) => filename.endsWith(".module.min.js")
        ? import(pathToFileURL(file).href)
        : createRequire(import.meta.url)(file)
      const [main, utils, line, xy] = await Promise.all(${JSON.stringify(paths)}.map(load))
      for (const facade of [main, utils]) {
        assert.equal(facade.ThemeProvider, api.ThemeProvider)
        assert.equal(facade.useTheme, api.useTheme)
      }
      assert.equal(line.LineChart, xy.LineChart)
      function Palette() {
        const theme = utils.useTheme()
        return React.createElement("span", { "data-category": theme.colors.categorical[0] })
      }
      const html = renderToStaticMarkup(React.createElement(
        api.ThemeProvider, { theme: { mode: "dark", colors: { categorical: ["#010203"] } } },
        React.createElement(Palette),
        React.createElement(line.LineChart, {
          data: [{ x: 0, y: 1, series: "a" }, { x: 1, y: 2, series: "a" }],
          xAccessor: "x", yAccessor: "y", lineBy: "series", colorBy: "series"
        })
      ))
      assert.match(html, /data-category="#010203"/)
      assert.match(html, /<path[^>]*stroke="#010203"/)
    `)
  })
}

for (const entry of ["./utils/core", "./xy", "./realtime"]) {
  for (const target of publicTargets(entry)) {
    test(`${entry} (${target.conditions}) inherits tooltip chrome from the public theme entry`, () => {
      const esm = target.file.endsWith(".module.min.js")
      const themeFile = resolve(root, pkg.exports["./themes/react"][esm ? "import" : "require"])
      exercise(target, `
        const { default: React } = await import("react")
        const { renderToStaticMarkup } = await import("react-dom/server")
        const themeApi = filename.endsWith(".module.min.js")
          ? await import(pathToFileURL(${JSON.stringify(themeFile)}).href)
          : createRequire(import.meta.url)(${JSON.stringify(themeFile)})
        for (const chrome of ["none", "default"]) {
          const markup = renderToStaticMarkup(React.createElement(
            themeApi.ThemeProvider, { theme: { tooltip: { chrome } } },
            api.Tooltip({ title: "name" })({ name: "Requests" })
          ))
          assert.match(markup, /Requests/)
          assert.equal(markup.includes("padding:8px 12px"), chrome === "default")
        }
      `)
    })
  }
}

test("every named import between published ESM chunks is exported by its target", async () => {
  // A shared entry that re-exports a fixed list of names can fall behind the
  // module it shares; a chunk importing the missing name then fails to load in
  // the browser, which no build step reports. Parse every chunk and check.
  const { readdirSync } = await import("node:fs")
  const ts = (await import("typescript")).default
  const dist = resolve(root, "dist")
  const files = readdirSync(dist).filter((file) => file.endsWith(".min.js") && !file.includes("-cjs-") && !file.endsWith(".cjs"))
  const parse = (file) =>
    ts.createSourceFile(file, readFileSync(resolve(dist, file), "utf8"), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const exportsOf = new Map()
  const named = (file) => {
    if (exportsOf.has(file)) return exportsOf.get(file)
    const names = new Set()
    const stars = []
    for (const statement of parse(file).statements) {
      if (!ts.isExportDeclaration(statement)) continue
      if (!statement.exportClause) {
        if (statement.moduleSpecifier) stars.push(statement.moduleSpecifier.text.replace(/^\.\//, ""))
        continue
      }
      if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) names.add(element.name.text)
      }
    }
    exportsOf.set(file, names)
    for (const star of stars) if (existsSync(resolve(dist, star))) for (const name of named(star)) names.add(name)
    return names
  }
  const missing = []
  let checked = 0
  for (const file of files) {
    const source = parse(file)
    // Only ESM chunks: a CommonJS file has no import declarations to check.
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement)) continue
      const target = statement.moduleSpecifier.text
      if (!target.startsWith("./")) continue
      const bindings = statement.importClause?.namedBindings
      if (!bindings || !ts.isNamedImports(bindings)) continue
      const available = named(target.slice(2))
      for (const element of bindings.elements) {
        checked++
        const imported = (element.propertyName ?? element.name).text
        if (!available.has(imported)) missing.push(`${file} imports ${imported} from ${target}`)
      }
    }
  }
  assert.ok(checked > 100, `expected to check the chunk graph, checked ${checked} imports`)
  assert.deepEqual(missing, [])
})
