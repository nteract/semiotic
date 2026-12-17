import test from "node:test"
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { affected, checkChartProfiles } from "./affected.mts"
import { corpus as charts } from "./chart-solvers/corpus.mjs"
import { checkerFamilies } from "./native.mts"
import { inspect } from "./metrics.mts"
import { families, frame } from "./fixtures.mts"
import {
  basis,
  decide,
  equivalenceAllowance,
  overflowTransition,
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

test("a build that changes no output graduates without claiming a gain", () => {
  const original = base()
  const module = { sameModule: true, sameOutput: true }
  const output = { sameModule: false, sameOutput: true }
  assert.equal(basis(module), "identical-module")
  assert.equal(basis(output), "identical-output")
  assert.equal(basis({ sameModule: false, sameOutput: false }), "strict-gain")
  // The same module is not timed against itself.
  assert.deepEqual(decide(original, { ...base(), p99Ns: [900, 900] }, module), [])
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
    "crates/network/src/families/supplied.rs",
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
  const names = charts.map(([name]) => name)
  checkChartProfiles(dispatcher(names))
  for (const alias of ["unreviewed", "new_chart", "New-chart", ""]) {
    assert.throws(() => checkChartProfiles(dispatcher([...names, alias])), /differs/)
  }
  const constantArm = dispatcher(names).replace("_ =>", "EXTRA => solve(),\n_ =>")
  assert.throws(() => checkChartProfiles(constantArm), /unrecognized/)
  assert.throws(() => checkChartProfiles(dispatcher(names.slice(1))), /differs/)
  assert.throws(() => checkChartProfiles(""), /unrecognized/)
})
