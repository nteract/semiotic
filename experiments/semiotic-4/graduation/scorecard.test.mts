import test from "node:test"
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { affected, checkChartProfiles, checkRecipeProfiles } from "./affected.mts"
import { additionalFrame, additionalRecipes, chainRecipes, expectedRecipe } from "./recipe-controls.mts"
import { corpus as charts } from "./chart-solvers/corpus.mjs"
import { checkerFamilies } from "./native.mts"
import { inspect } from "./metrics.mts"
import { checkSelection, measureHierarchy } from "./treemap-family.mts"
import { families, frame, rankingFrame, recipeFrame, type Request } from "./fixtures.mts"
import {
  basis,
  decide,
  equivalenceAllowance,
  overflowTransition,
  qualityChanges,
  sampling,
  selectFamilies,
  type Score
} from "./scorecard.mts"

const base = (): Score => ({
  gaps: [3, 2],
  hardViolations: [],
  displacement: 10,
  p99Ns: [220, 230],
  samples: [320, 320]
})

test("graduation needs hard validity, a strict gain, and p99 parity simultaneously", () => {
  const original = base()
  assert.deepEqual(decide(original, { ...base(), gaps: [3, 1] }), [])
  assert.deepEqual(decide(original, { ...base(), displacement: 9 }), [])
  for (const bad of [
    base(),
    { ...base(), p99Ns: [200, 200] },
    { ...base(), gaps: [2, 1], hardViolations: ["clipped"] },
    { ...base(), gaps: [2, 1], p99Ns: [221, 200] },
    { ...base(), p99Ns: [0, 0] },
    { ...base(), gaps: [1, NaN] },
    { ...base(), samples: [320] },
    { ...base(), gaps: [1, 1], displacement: Infinity }
  ])
    assert.notEqual(decide(original, bad).length, 0)
})

test("a gain in one objective keeps a loss in the other visible", () => {
  const original = base()
  const moved = { ...base(), gaps: [3, 1], displacement: 1000 }
  assert.deepEqual(qualityChanges(original, moved), { improved: ["summedGap"], worsened: ["displacement"] })
  assert.deepEqual(qualityChanges(moved, original), { improved: ["displacement"], worsened: ["summedGap"] })
  assert.deepEqual(qualityChanges(original, { ...base(), gaps: [2, 3], displacement: 10 + 1e-12 }),
    { improved: [], worsened: [] })
})

test("a build that changes no output graduates without claiming a gain", () => {
  const original = base()
  const module = { sameModule: true, sameOutput: true }
  const output = { sameModule: false, sameOutput: true }
  assert.equal(basis(module), "identical-module")
  assert.equal(basis(output), "identical-output")
  assert.equal(basis({ sameModule: false, sameOutput: false }), "strict-gain")
  // The same module is not timed against itself.
  assert.deepEqual(decide(original, { ...base(), p99Ns: [900, 900] }, module), [])
  assert.deepEqual(decide(original, { ...base(), displacement: 9 }, { sameModule: true, sameOutput: false }),
    ["identical WASM produced different output"])
  // A rebuilt module with identical output may be slower, within the allowance.
  assert.deepEqual(decide(original, { ...base(), p99Ns: [270, 280] }, output), [])
  assert.deepEqual(decide(original, { ...base(), p99Ns: [280, 230] }, output), [
    "release WASM p99 beyond the equivalence allowance"
  ])
  // Neither path excuses an illegible drawing or an incomplete measurement.
  for (const evidence of [module, output]) {
    assert.notEqual(
      decide(original, { ...base(), hardViolations: ["clipped"] }, evidence).length,
      0
    )
    assert.notEqual(decide(original, { ...base(), samples: [320] }, evidence).length, 0)
  }
  // Changed output still has to earn its place.
  assert.notEqual(decide(original, base()).length, 0)
})

test("short calls need the full sampling window on each side and keep the same p99 limits", () => {
  const output = { sameModule: false, sameOutput: true }
  const complete = { ...base(), samples: [4096, 4096], p99Ns: [200, 200] }
  const incomplete = { ...complete, samples: [4096, 320] }
  for (const family of ["axis-labels", "annotations", "chart-solvers"] as const) {
    assert.deepEqual(sampling(family), {
      warmupPerFrame: 1024, samplesPerFrame: 4096, percentile: 0.99
    })
    assert.deepEqual(decide(incomplete, complete, output, family), [
      "base has incomplete or invalid measurements"
    ])
    assert.deepEqual(decide(complete, incomplete, output, family), [
      "candidate has incomplete or invalid measurements"
    ])
    assert.deepEqual(decide(complete, { ...complete, p99Ns: [250, 250] }, output, family), [])
    assert.deepEqual(decide(complete, { ...complete, p99Ns: [250, 251] }, output, family), [
      "release WASM p99 beyond the equivalence allowance"
    ])
    const improved = { ...complete, displacement: 9, p99Ns: [201, 200] }
    assert.deepEqual(decide(complete, improved, undefined, family), ["release WASM p99 regression"])
  }
  for (const family of families) {
    if (family === "axis-labels" || family === "annotations") continue
    assert.deepEqual(sampling(family), {
      warmupPerFrame: 40, samplesPerFrame: 320, percentile: 0.99
    })
  }
})

test("process and physics have their own allowance, and only for identical output", () => {
  const original = base()
  const output = { sameModule: false, sameOutput: true, overflowTransition: true }
  const beyond = ["release WASM p99 beyond the equivalence allowance"]
  const {overflowCheckTransition: transition} = JSON.parse(readFileSync(new URL("./thresholds.json", import.meta.url), "utf8"))
  const {baseWorkspaceSha256: before, candidateWorkspaceSha256: after} = transition
  assert.match(before, /^[0-9a-f]{64}$/)
  assert.match(after, /^[0-9a-f]{64}$/)
  assert.notEqual(before, after)
  assert.equal(overflowTransition(before, after), true)
  assert.equal(overflowTransition(after, after), false)
  assert.equal(overflowTransition(before, undefined), false)
  assert.equal(overflowTransition(undefined, undefined), false)
  assert.equal(equivalenceAllowance("physics"), 1.25)
  assert.equal(equivalenceAllowance("process"), 1.25)
  // The two families that pay most for release overflow checks.
  assert.equal(equivalenceAllowance("process", true), 2)
  assert.equal(equivalenceAllowance("physics", true), 2.2)
  for (const family of families)
    if (family !== "process" && family !== "physics")
      assert.equal(equivalenceAllowance(family), 1.25, family)
  assert.equal(equivalenceAllowance(), 1.25)
  // 1.8 times the base: inside both family figures, outside the general one.
  const slower = { ...base(), p99Ns: [396, 414] }
  assert.deepEqual(decide(original, slower, output, "process"), [])
  assert.deepEqual(decide(original, slower, output, "physics"), [])
  assert.deepEqual(decide(original, slower, output, "sankey"), beyond)
  assert.deepEqual(decide(original, slower, output), beyond)
  assert.deepEqual(decide(original, slower, { ...output, overflowTransition: false }, "process"), beyond)
  // Each figure is a bound on each snapshot, and the two differ.
  assert.deepEqual(decide(original, { ...base(), p99Ns: [440, 460] }, output, "process"), [])
  assert.deepEqual(decide(original, { ...base(), p99Ns: [441, 230] }, output, "process"), beyond)
  assert.deepEqual(decide(original, { ...base(), p99Ns: [441, 230] }, output, "physics"), [])
  assert.deepEqual(decide(original, { ...base(), p99Ns: [220, 507] }, output, "physics"), beyond)
  // Changed output is held to parity whatever the family, and a hard
  // violation is never bought with time.
  assert.deepEqual(
    decide(original, { ...base(), gaps: [2, 1], p99Ns: [221, 230] }, undefined, "process"),
    ["release WASM p99 regression"]
  )
  assert.notEqual(
    decide(original, { ...slower, hardViolations: ["clipped"] }, output, "physics").length,
    0
  )
})

test("the axis scorecard checks marks independently of solver claims", () => {
  const input = frame("axis-labels", true)
  const fake = { plan: 0, selected: [1, 2, 2], count: 7, score: 9999 }
  const result = inspect("axis-labels", input, fake)
  assert.ok(result.hardViolations.includes("required tick omitted"))
  assert.ok(result.hardViolations.includes("overlapping tick labels"))
  assert.ok(result.hardViolations.some((v) => v.includes("duplicate")))
})

test("an annotation that hides a data point fails even with a reported zero score", () => {
  const input = {
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    gap: 4,
    obstacles: [{ x: 25, y: 25, width: 3, height: 3 }],
    labels: [{ id: "station", x: 21, y: 40, width: 20, height: 12 }]
  }
  const result = inspect("annotations", input, {
    placements: [
      {
        id: "station",
        rect: { x: 25, y: 24, width: 20, height: 12 },
        dataOverlap: 0,
        score: [0, 0, 0, 0, 0]
      }
    ]
  })
  assert.ok(
    result.hardViolations.includes("label occludes data or reserved text")
  )
})

test("nested treemap checks rounded geometry independently of the solver", () => {
  const input = { nodes: [
    { id: "root" }, { id: "group", parent: "root" },
    { id: "a", parent: "group" }, { id: "b", parent: "group" },
    { id: "c", parent: "root" }
  ] }
  const nodes = [
    [18, 18, 564, 364, 3],
    [18, 18, 564, 242.666666667, 2],
    [18, 18, 282, 242.666666667, 1],
    [300, 18, 282, 242.666666667, 1],
    [18, 260.666666667, 564, 121.333333333, 1]
  ].map(([left, top, width, height, value], i) => ({
    ...input.nodes[i], shape: "rect", label: input.nodes[i].id, value,
    left, top, width, height,
    x: left + width / 2, y: Math.round((top + height / 2) * 1000) / 1000
  }))
  const scene = { width: 600, height: 400, nodes }
  const report = { candidates: [{ scene }], ranking: { selected: 0 } }
  const result = measureHierarchy(input, report)
  assert.deepEqual([...result.points.keys()], ["a", "b", "c"])
  assert.equal(result.deficit, 0)
  assert.ok(Math.abs(result.gap - (564 * 3 / 364 - 1)) < 1e-9)
  for (const [change, reason] of [
    [{ parent: "root" }, /wrong node identity/],
    [{ value: 2 }, /wrong mass/],
    [{ left: 17, x: 158 }, /outside parent/],
    [{ left: 19, x: 160 }, /overlap/],
    [{ width: 281.9999999 }, /incomplete coverage/],
    [{ width: 281, x: 158.5 }, /wrong area/]
  ] as const) {
    const altered = structuredClone(report)
    Object.assign(altered.candidates[0].scene.nodes[2], change)
    assert.throws(() => measureHierarchy(input, altered), reason)
  }
})

test("treemap selection breaks score ties using active costs then source order", () => {
  const candidates = [9, 8, 8, 1].map((leaveRoom, i) => ({
    metrics: { leaveRoom, keepGroupsTogether: i }
  }))
  const ranking = { weights: { leaveRoom: 1, keepGroupsTogether: 0 }, scores: [0, 0, 0, 1], selected: 1 }
  checkSelection({ ranking, candidates })
  for (const selected of [0, 2, 3])
    assert.throws(() => checkSelection({ ranking: { ...ranking, selected }, candidates }))
})

test("derive families from trusted base policy and reject uncovered solver surfaces", () => {
  const path = (s: string) => "experiments/semiotic-4/crates/" + s
  for (const suffix of ["", "/grid", "/strips", "/windmill"])
    assert.deepEqual(affected([path("network/src/families/treemap_adaptive" + suffix + ".rs")]), ["treemap"])
  assert.throws(() => affected([path("network/src/families/treemap_adaptive/new.rs")]), /unclassified/)
  assert.deepEqual(checkerFamilies([path("network/tests/treemap_adaptive.rs")]), ["treemap"])
  assert.deepEqual(affected([path("network/src/dag_optimal.rs")]), [
    "layered-dag",
    "sankey"
  ])
  assert.deepEqual(affected([path("network/src/dag_refine.rs")]), [
    "layered-dag",
    "sankey"
  ])
  for (const module of ["solver", "solver/frame", "solver/geometry", "solver/readings", "solver/records", "solver/style", "solver/geo", "solver/geo/paint", "solver/camera"]) {
    assert.deepEqual(affected([path("static/src/" + module + ".rs")]), ["chart-solvers"])
  }
  assert.throws(() => affected([path("static/src/solver/unregistered.rs")]), /unclassified/)
  assert.deepEqual(affected([path("physics/src/placement.rs")]), ["physics"])
  for (const module of ["feed", "charts", "charts/programs", "charts/routes"])
    assert.deepEqual(affected([path("physics/src/" + module + ".rs")]), ["physics"])
  assert.throws(() => affected([path("physics/src/charts/unregistered.rs")]), /unclassified/)
  assert.deepEqual(affected([path("network/tests/dag.rs"), "README.md"]), [])
  assert.throws(
    () => affected([path("network/src/new_solver.rs")]),
    /unclassified/
  )
  assert.throws(() => affected([path("new-chart/src/lib.rs")]), /unclassified/)
  assert.throws(() => affected([path("physics/src/galton.rs")]), /unclassified/)
  assert.throws(() => affected([path("network/src/another_delivery.rs")]), /unclassified/)
  assert.throws(() => affected([path("chart-core/src/other_service.rs")]), /unclassified/)
  assert.deepEqual(affected([path("chart-core/src/service.rs")]), [])
  assert.deepEqual(affected([path("static/src/scene/rect.rs")]), ["axis-labels"])
  // The ticks a request asks for are chosen by the same solver.
  assert.deepEqual(affected([path("static/src/scene/ticks.rs")]), ["axis-labels"])
  // Appearance and serialization modules are outside the measured solvers.
  assert.deepEqual(
    affected([
      path("chart-core/src/theme.rs"),
      path("chart-core/src/theme/resolve.rs"),
      path("static/src/svg/rect.rs"),
      path("static/src/semantic/rect.rs"),
      path("static/examples/rect_view.rs")
    ]),
    []
  )
  // Fitting mark sizes and placing frame furniture use the existing tick policy.
  assert.deepEqual(
    affected([
      path("chart-core/src/theme/sizes.rs"),
      path("static/src/scene/frame.rs"),
      path("static/src/svg/frame.rs"),
      path("static/src/semantic/frame.rs")
    ]),
    []
  )
  // Intent lowering is measured with every network chart. Recommendation and
  // the native executable measure nothing.
  const networkFamilies = selectFamilies("all").filter(
    (f) => !["axis-labels", "annotations", "physics"].includes(f)
  )
  for (const file of [
    "network/src/families/supplied.rs",
    "network/src/delivery.rs",
    "network/src/intent.rs",
    "chart-core/src/intent.rs",
    "chart-core/src/intent/model.rs",
    "chart-core/src/intent/lower.rs",
    "chart-core/src/intent/receipt.rs"
  ])
    assert.deepEqual(affected([path(file)]), networkFamilies)
  for (const file of ["intent-vocabulary", "frame-vocabulary"])
    assert.deepEqual(affected(["experiments/semiotic-4/contracts/" + file + ".json"]), networkFamilies)
  assert.deepEqual(
    affected([
      path("chart-core/src/intent/recommend.rs"),
      path("chart-core/src/bin/intent.rs")
    ]),
    []
  )
  assert.throws(() => affected([path("chart-core/src/intent/solver.rs")]), /unclassified/)
  assert.throws(() => affected([path("chart-core/src/theme/solver.rs")]), /unclassified/)
  assert.throws(() => affected([path("static/src/scene/layout.rs")]), /unclassified/)
  assert.throws(() => affected([path("static/examples/rect_layout.rs")]), /unclassified/)
  assert.throws(() => selectFamilies("process,typo"))
  assert.throws(() => selectFamilies("process,process"))
})

test("unregistered modules, uncovered author controls and compiler-option changes fail closed", () => {
  const prefix = "experiments/semiotic-4/"
  for (const file of [
    "crates/scatter/src/new_solver.rs",
    "crates/network/src/process_new.rs",
    "crates/static/examples/new_solver.rs",
    "crates/network/src/goals.rs",
    "crates/network/src/families/supplied_extra.rs",
    "crates/network/src/motion_routes.rs",
    "crates/network/src/search.rs"
  ])
    assert.throws(() => affected([prefix + file]), /unclassified/)
  for (const path of [
    ".cargo/config",
    "experiments/.cargo/config.toml",
    prefix + ".cargo/config.toml",
    prefix + "crates/physics/.cargo/config"
  ])
    assert.deepEqual(affected([path]), selectFamilies("all"))
  assert.deepEqual(affected([prefix + "crates/scatter/src/observation.rs"]), [])
})

test("headless registration covers the reviewed dispatcher and both compiler scopes", () => {
  const crate = "experiments/semiotic-4/crates/chart-solvers/"
  assert.deepEqual(affected([crate + "src/spatial.rs"]), ["chart-solvers"])
  assert.deepEqual(affected([crate + "Cargo.toml"]), ["chart-solvers"])
  assert.throws(() => affected([crate + "src/unreviewed.rs"]), /unclassified/)
  assert.deepEqual(checkerFamilies([crate + "tests/properties.rs"]), ["chart-solvers"])
  assert.deepEqual(affected([".cargo/config.toml"], true), [...families, "chart-solvers"])
  const dispatcher = (names: string[]) => 'match chart.as_str() {\n' +
    names.map(name => JSON.stringify(name) + " => solve(),").join("\n") +
    '\n_ => return Err(format!("unknown chart {chart}")),\n}'
  const names = charts.map(([name]) => {
    assert(typeof name === "string")
    return name
  })
  checkChartProfiles(dispatcher(names))
  for (const alias of ["unreviewed", "new_chart", "New-chart", ""]) {
    assert.throws(() => checkChartProfiles(dispatcher([...names, alias])), /differs/)
  }
  const constantArm = dispatcher(names).replace("_ =>", "EXTRA => solve(),\n_ =>")
  assert.throws(() => checkChartProfiles(constantArm), /unrecognized/)
  assert.throws(() => checkChartProfiles(dispatcher(names.slice(1))), /differs/)
  assert.throws(() => checkChartProfiles(""), /unrecognized/)
})

test("the supplied pool must keep the evidence and rank every candidate", () => {
  for (const expanded of [false, true]) {
    const input = rankingFrame(expanded)
    const { goals, ...pool } = input
    const ranking = {
      weights: goals, selected: expanded ? 2 : 1,
      scores: expanded ? [1000000, 383300, 100000] : [1000000, 100000],
      ranges: { keepGroupsTogether: [0, 6], keepOrder: [0, expanded ? 8 : 4], shortenLinks: [expanded ? 7 : 15, 25] }
    }
    const result: Request = { ...pool, scope: "supplied-measurements", ranking }
    const errors = (out: object) => inspect("matrix", input, out).hardViolations
    assert.deepEqual(errors(result), [])
    assert.ok(errors({ ...result, evidenceId: "changed" }).length)
    assert.ok(errors({ ...result, ranking: { ...ranking, selected: 0 } }).length)
    assert.ok(errors({ ...result, ranking: { ...ranking, scores: [0, 1] } }).length)
    for (const candidate of input.candidates) {
      assert.equal(!!candidate.scene, expanded)
    }
    if (expanded) {
      const altered = structuredClone(result)
      altered.candidates[0].scene.edges[0].records[0].value++
      assert.deepEqual(errors(altered), ["supplied comparison changed its evidence"])
      const missing = structuredClone(result)
      delete missing.candidates[1].scene
      assert.deepEqual(errors(missing), ["supplied comparison changed its evidence"])
    }
  }
})

test("recipe checks reject changed readings, gauge sizes and movement inside a valid board", () => {
  for (const chart of ["FlowCircuitChart", "ChainReactionChart"] as const) {
    for (const expanded of [false, true]) {
      const input = recipeFrame(chart, expanded)
      const { modules, data, pipes } = input.recipe.spec
      const rows = modules ?? data
      const xs = expanded ? [29, 72, 116, 159, 203, 246, 290] : [33, 83, 134, 185, 235, 286]
      const positions = xs.map(x => ({ x, y: 90 }))
      const radii = [4, 5, 6, 9, 14, 15, 6]
      const readings = [null, 0, 3, 16, 99, 121, 1]
      const edges = expanded ? [8, 51, 94, 138, 181, 225, 268, 312] : [8, 58, 109, 160, 210, 261, 312]
      const bodies = positions.map((position, i) => ({
        id: rows[i].id, radius: modules ? radii[i] : 9, fixed: !!modules,
        region: { left: edges[i], right: edges[i + 1], top: 14, bottom: 166 },
        target: position, position, velocity: { x: 0, y: 0 },
        alternatives: modules ? [] : [{ x: position.x, y: 72 }, { x: position.x, y: 108 }]
      }))
      const semantics = bodies.map(({ id }, i) => modules ? { id, queued: readings[i] } : {
        id, lane: "build", depth: i, state: ["done", "ready"][i] ?? "waiting",
        prerequisites: i ? [rows[i - 1].id] : []
      })
      const paths = positions.slice(1).map((_, i) => ({
        label: pipes ? "p" + i : rows[i].id + " → " + rows[i + 1].id,
        points: positions.slice(i, i + 2)
      }))
      const zones = modules ? bodies.map(({ id, region }) => ({ label: id, ...region }))
        : [{ label: "build", left: 8, right: 312, top: 14, bottom: 166 }]
      const bodyLabels = Object.fromEntries(semantics.map(({ id }, i) => [id, modules
        ? id + " · queue " + (readings[i] ?? "unmeasured")
        : id + " · build · " + (["done", "ready"][i] ?? "waiting")]))
      const output = {
        projection: {
          request: { version: 1, chart, width: 320, height: 180, ticks: 16, gravity: { x: 0, y: 0 },
            priority: "separation", budget: 512, contacts: "observe", bodies },
          semantics, context: { paths, bodyLabels, pins: [], zones }
        },
        report: {
          trace: Array.from({ length: 17 }, () => positions.map(p => ({ ...p, vx: 0, vy: 0 }))),
          optimized: { positions: structuredClone(positions) }
        }
      }
      const errors = () => inspect("physics", input, output).hardViolations
      assert.deepEqual(errors(), [])
      function reject(item: object, change: object, message: string) {
        const original = { ...item }
        Object.assign(item, change)
        assert.deepEqual(errors(), [message])
        Object.assign(item, original)
      }
      reject(bodies[0], { radius: 15 }, "incorrect recipe body")
      reject(bodies[0], { region: bodies[1].region }, "incorrect recipe body")
      reject(bodies[0], { alternatives: [{ x: 80, y: 90 }] }, "incorrect recipe body")
      reject(output.projection.request, { contacts: "exchange" }, "incorrect recipe board")
      reject(output.projection.request, { budget: 5 }, "incorrect recipe board")
      reject(zones[0], { label: "other" }, "incorrect recipe context")
      reject(bodyLabels, { [rows[0].id]: "other" }, "incorrect recipe context")
      if (modules) {
        reject(semantics[0], { queued: 0 }, "incorrect recipe reading")
        reject(bodies[1], { radius: 4 }, "incorrect recipe body")
      } else {
        reject(semantics[0], { lane: "other" }, "incorrect recipe reading")
        reject(semantics[0], { state: "waiting" }, "incorrect recipe reading")
        reject(semantics[1], { state: "waiting" }, "incorrect recipe reading")
        reject(semantics[2], { state: "ready" }, "incorrect recipe reading")
      }
      reject(paths[0], { label: "wrong" }, "incorrect recipe connections")
      reject(output.report.trace[8][0], { x: xs[0] + 1 }, "unexpected recipe motion")
      reject(output.report.trace[16][0], { vy: 1 }, "unexpected recipe motion")
      assert.deepEqual(errors(), [])
    }
  }
})

test("every physics recipe must have a pair of scored inputs", () => {
  const charts = [...additionalRecipes, ...chainRecipes]
  const dispatcher = (names: string[]) => "enum Recipe {\n" +
    names.map(name => "    " + name + "(Object<programs::Input>),").join("\n") + "\n}"
  checkRecipeProfiles(dispatcher(charts))
  assert.throws(() => checkRecipeProfiles(dispatcher([...charts, "AnotherChart"])), /differs/)
  assert.throws(() => checkRecipeProfiles(dispatcher(charts.slice(1))), /differs/)
  assert.throws(() => checkRecipeProfiles("enum Recipe { Unknown, }"), /unrecognized/)
  for (const chart of additionalRecipes) {
    const pair = [additionalFrame(chart, false), additionalFrame(chart, true)]
    assert.notDeepEqual(pair[0], pair[1], chart)
    for (const input of pair) {
      const example = expectedRecipe(input)
      const errors = () => inspect("physics", input, example).hardViolations
      assert.deepEqual(errors(), [], chart)
      example.projection.semantics[0].id = "forged"
      assert.ok(errors().includes("incorrect recipe projection"), chart)
      const changed = expectedRecipe(input)
      changed.report.trace[7][0].x++
      assert.deepEqual(inspect("physics", input, changed).hardViolations, ["unexpected recipe motion"], chart)
      const altered = expectedRecipe(input)
      altered.projection.request.bodies[0].radius++
      assert.ok(inspect("physics", input, altered).hardViolations.includes("incorrect recipe projection"), chart)
    }
  }
})

test("short author controls require the full sample and keep the family timing gate", () => {
  const evidence = { sameModule: false, sameOutput: true }
  for (const family of ["matrix", "physics"] as const) {
    assert.deepEqual(sampling(family, true), {
      warmupPerFrame: 1024, samplesPerFrame: 4096, percentile: 0.99
    })
    const complete = { ...base(), samples: [4096, 4096], p99Ns: [200, 200] }
    assert.deepEqual(decide(complete, base(), evidence, family, true), [
      "candidate has incomplete or invalid measurements"
    ])
    assert.deepEqual(decide(complete, { ...complete, p99Ns: [250, 251] }, evidence, family, true), [
      "release WASM p99 beyond the equivalence allowance"
    ])
  }
})
