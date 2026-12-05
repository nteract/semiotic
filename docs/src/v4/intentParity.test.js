// Semiotic 4's intent vocabulary and chart registry were ported from
// Semiotic 3. This test holds the port to its source: the same intents, acts
// and enumerations, the same fit decisions and task scores on a grid of data
// shapes, and a measured rate of agreement with Semiotic 3's expert picks.
//
// The registry is evaluated by the Rust recommender, built here once. Nothing
// in this file re-implements it. Semiotic 3 runtime code is read and never
// changed.
//
// Not ported, and not compared: caveat wording (rewritten in Semiotic 4's
// style), the caveat that guesses a category axis holds time bins from its
// values, chart variants, and the scale, quality and receivability biases,
// which need profiles Semiotic 4 does not have.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { getCapabilities } from "../../../src/components/ai/chartCapabilities"
import { resolveCommunicativeAct } from "../../../src/components/ai/describeChart"
import { listIntents } from "../../../src/components/ai/intents"
import { profileData } from "../../../src/components/ai/profileData"
import { CANONICAL_FIXTURES } from "../../../src/components/ai/qualityFixtures"

const root = resolve(import.meta.dirname, "../../..")
const experiment = resolve(root, "experiments/semiotic-4")
const read = (path) => JSON.parse(readFileSync(resolve(root, path), "utf8"))
const vocabulary = read("experiments/semiotic-4/contracts/intent-vocabulary.json")
const registry = read("experiments/semiotic-4/contracts/chart-capabilities.json")
const binary = resolve(experiment, "target/debug/semiotic4-intent")

function tool(command, request) {
  return JSON.parse(
    execFileSync(binary, [command], {
      input: JSON.stringify(request),
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"]
    })
  )
}

beforeAll(() => {
  execFileSync(
    "cargo",
    ["build", "--quiet", "--locked", "-p", "semiotic-chart-core", "--features", "recommend", "--bin", "semiotic4-intent"],
    { cwd: experiment, stdio: "inherit" }
  )
}, 600_000)

describe("the intent vocabulary", () => {
  it("has every Semiotic 3 intent with its label and description, and one more", () => {
    const tasks = vocabulary.tasks.map(({ id, label, description }) => ({ id, label, description }))
    const built = listIntents().map(({ id, label, description }) => ({ id, label, description }))
    expect(tasks.slice(0, built.length)).toEqual(built)
    // Semiotic 4's view suggestion answers a lookup with a table.
    expect(tasks.slice(built.length).map((task) => task.id)).toEqual(["lookup"])
  })

  it("gives each intent the act Semiotic 3 resolves for it", () => {
    for (const task of vocabulary.tasks.filter((task) => task.id !== "lookup")) {
      const act = resolveCommunicativeAct("Unregistered", { intentScores: { [task.id]: 5 } })
      expect(task.act, task.id).toBe(act)
    }
    // Semiotic 3 gives the remaining act, presenting, to a single focal value.
    expect(vocabulary.tasks.find((task) => task.id === "lookup").act).toBe("presenting")
    expect(new Set(vocabulary.tasks.map((task) => task.act)).size).toBe(vocabulary.acts.length - 0)
    expect(vocabulary.acts).toHaveLength(11)
  })

  it("uses the enumerations of the portable purpose contract and audience profile", () => {
    const purpose = read("spec/v0.1/artifact-contract.schema.json")
    const enums = new Map()
    JSON.stringify(purpose, (key, value) => {
      if (value && Array.isArray(value.enum)) enums.set(key, value.enum)
      return value
    })
    expect(enums.get("strength")).toEqual(vocabulary.strengths)
    expect(enums.get("source")).toEqual(vocabulary.sources)
    expect(enums.get("stakes")).toEqual(vocabulary.stakes)
    const audience = read("spec/v0.1/audience-profile.schema.json").properties
    expect(audience.receptionModality.enum).toEqual(vocabulary.modalities)
    const schema = read("experiments/semiotic-4/contracts/intent.schema.json").$defs.intent.properties.audience.properties
    expect(Object.keys(schema).sort()).toEqual(
      Object.keys(audience).filter((key) => key !== "specVersion").sort()
    )
    expect(schema.exposureLevel.enum).toEqual(audience.exposureLevel.enum)
  })
})

// A Semiotic 3 data profile with the facts of a declared shape and nothing
// else. Descriptors read these members and no others for the charts below.
function profileOf(shape) {
  const base = {
    data: [], fields: {}, hasRepeatedX: false, monotonicX: false, hasTimeAxis: false,
    hasNetwork: false, hasHierarchy: false, hasGeo: false,
    candidates: { x: [], y: [], size: [], category: [], series: [], time: [] }, primary: {}
  }
  if (shape.kind === "network") {
    const edge = shape.timed ? { startTime: 0, endTime: 1 } : {}
    return {
      ...base, rowCount: shape.links ?? 0, hasNetwork: true,
      network: { nodes: Array(shape.nodes ?? 0).fill({}), edges: Array(shape.links ?? 0).fill(edge) }
    }
  }
  if (shape.kind === "hierarchy") return { ...base, rowCount: shape.nodes ?? 0, hasHierarchy: true, hierarchy: {} }
  const x = shape.x ?? "none"
  const measures = shape.measures ?? 0
  const y = Array.from({ length: measures }, (_, i) => ({
    field: "m" + i, kind: "numeric", ...(i === 0 && shape.distinctValues !== undefined && { distinctCount: shape.distinctValues })
  }))
  const category = Array.from({ length: shape.categoryFields ?? 0 }, (_, i) => ({ field: "c" + i, kind: "categorical" }))
  return {
    ...base,
    rowCount: shape.rows ?? 0,
    data: shape.signedChanges ? [{ m0: -1 }, { m0: 1 }] : [{ m0: 1 }, { m0: 2 }],
    candidates: {
      ...base.candidates, y, category,
      x: x === "none" ? [] : [{ field: "x", kind: x === "time" ? "date" : "numeric" }]
    },
    primary: {
      ...(x !== "none" && { x: "x" }), ...(x === "time" && { time: "x" }),
      ...(measures && { y: "m0" }),
      // Semiotic 3 reads a second measure beside an unordered x as a size.
      ...(measures >= 2 && x === "unordered" && { size: "m1" }),
      ...(category.length && { category: "c0" }), ...(shape.series && { series: "s" })
    },
    categoryCount: shape.categories ?? 0,
    seriesCount: shape.series ?? 0,
    uniqueXCount: shape.distinctX,
    hasRepeatedX: Boolean(shape.repeatedX),
    monotonicX: x === "time" || x === "ordered",
    hasTimeAxis: x === "time",
    xProvenance: { time: "time", ordered: "named", unordered: "scatter" }[x]
  }
}

// Every threshold in the registry, one fact at a time around a few bases,
// then a seeded sample of the whole space.
function shapes() {
  const facts = {
    rows: [0, 1, 2, 3, 4, 9, 10, 60, 600],
    x: ["none", "time", "ordered", "unordered"],
    distinctX: [undefined, 3, 4, 30, 31, 50, 51],
    repeatedX: [false, true],
    measures: [0, 1, 2, 3],
    distinctValues: [undefined, 5, 6],
    signedChanges: [false, true],
    categoryFields: [0, 1, 2],
    categories: [1, 6, 8, 9, 50, 51],
    series: [0, 1, 2, 6, 7, 8, 9]
  }
  const bases = [
    { rows: 60, x: "time", distinctX: 12, measures: 1, series: 3 },
    { rows: 60, x: "unordered", measures: 1 },
    { rows: 8, x: "none", measures: 1, categoryFields: 1, categories: 8 },
    { rows: 600, x: "ordered", distinctX: 40, measures: 2, categoryFields: 2, categories: 6, series: 2, signedChanges: true }
  ]
  const clean = (shape) => {
    const out = { kind: "table", ...shape }
    for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key]
    // A table with no category field has no categories.
    if (!out.categoryFields) delete out.categories
    else out.categories ??= 6
    return out
  }
  const all = bases.flatMap((base) => [
    clean(base),
    ...Object.entries(facts).flatMap(([fact, values]) => values.map((value) => clean({ ...base, [fact]: value })))
  ])
  let state = 20261204
  const pick = (values) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return values[state % values.length]
  }
  for (let i = 0; i < 500; i++) {
    all.push(clean(Object.fromEntries(Object.entries(facts).map(([fact, values]) => [fact, pick(values)]))))
  }
  for (const nodes of [1, 2, 3, 9, 500, 501]) {
    for (const links of [0, 1, 2, 3, 14]) for (const timed of [false, true]) all.push({ kind: "network", nodes, links, timed: timed && links > 0 })
  }
  for (const nodes of [1, 3, 4, 30]) all.push({ kind: "hierarchy", nodes })
  return all
}

describe("the chart registry", () => {
  const capabilities = new Map(getCapabilities().map((capability) => [capability.component, capability]))
  const ported = registry.charts.filter((chart) => chart.source)
  // One process per shape, so each shape is explained once for both tests.
  const explained = new Map()
  const explain = (shape) => {
    const key = JSON.stringify(shape)
    if (!explained.has(key)) explained.set(key, tool("explain", { version: 1, data: shape }))
    return explained.get(key)
  }

  it("names a Semiotic 3 descriptor for every chart but the table, with the same rubric", () => {
    expect(registry.charts.filter((chart) => !chart.source).map((chart) => chart.id)).toEqual(["table"])
    for (const chart of ported) {
      const capability = capabilities.get(chart.source.component)
      expect(capability, chart.id).toBeTruthy()
      expect(chart.rubric, chart.id).toEqual(capability.rubric)
      expect(() => readFileSync(resolve(root, chart.source.descriptor))).not.toThrow()
    }
  })

  it("fits the same shapes and gives the same task scores as the descriptors", () => {
    const differences = new Map()
    const note = (key, shape, detail) => {
      if (!differences.has(key)) differences.set(key, `${detail} on ${JSON.stringify(shape)}`)
    }
    let compared = 0
    for (const shape of shapes()) {
      const charts = new Map(explain(shape).charts.map((chart) => [chart.chart, chart]))
      const profile = profileOf(shape)
      for (const chart of ported) {
        const capability = capabilities.get(chart.source.component)
        const ours = charts.get(chart.id)
        const theirs = capability.fits(profile)
        if ((theirs === null) !== ours.fits) {
          note(`${chart.id}: fit`, shape, `Semiotic 3 says ${JSON.stringify(theirs)}, the registry says ${JSON.stringify(ours.reasons ?? "fits")}`)
          continue
        }
        if (!ours.fits) continue
        const tasks = new Set([...Object.keys(capability.intentScores), ...Object.keys(ours.tasks)])
        for (const task of tasks) {
          const scorer = capability.intentScores[task]
          const score = typeof scorer === "function" ? scorer(profile) : scorer ?? 0
          const rounded = Math.max(0, Math.min(5, Math.round(score)))
          if (rounded !== (ours.tasks[task] ?? 0)) {
            note(`${chart.id}: ${task}`, shape, `Semiotic 3 scores ${rounded}, the registry scores ${ours.tasks[task] ?? 0}`)
          }
          compared++
        }
      }
    }
    // Every difference from Semiotic 3 is listed here with its reason. A new
    // one fails this test, and so does a listed one that no longer occurs.
    const listed = {}
    expect(Object.fromEntries(differences)).toEqual(listed)
    expect(compared).toBeGreaterThan(5000)
  }, 120_000)

  it("ranks an unstated purpose with Semiotic 3's data-shape weights, doubled to whole numbers", async () => {
    const { defaultProfileIntentWeights } = await import("../../../src/components/ai/intentWeights")
    for (const shape of shapes().filter((shape) => shape.kind === "table")) {
      const profile = profileOf(shape)
      // The registry reads a series as any series, and a category beside it as any category field.
      const theirs = Object.fromEntries(defaultProfileIntentWeights(profile).map(([task, weight]) => [task, weight * 2]))
      const ours = Object.fromEntries(explain(shape).unstatedPurpose.weights.map(({ id, weight }) => [id, weight]))
      expect(ours, JSON.stringify(shape)).toEqual(theirs)
    }
  }, 120_000)
})

// The facts of a declared shape, read from a Semiotic 3 profile of real rows.
function shapeOf(profile) {
  if (profile.hasNetwork && profile.network) {
    const timed = (edge) => (edge.startTime ?? edge.start) !== undefined && (edge.endTime ?? edge.end) !== undefined
    const { nodes, edges } = profile.network
    return { kind: "network", nodes: nodes.length, links: edges.length, timed: edges.length > 0 && edges.every(timed) }
  }
  if (profile.hasHierarchy && profile.hierarchy) return { kind: "hierarchy", nodes: profile.rowCount }
  const xField = profile.primary.x
  const xKind = profile.candidates.x.find((candidate) => candidate.field === xField)?.kind
  const numericX = xField && (!xKind || xKind === "numeric" || xKind === "date")
  const x = !numericX ? "none"
    : profile.hasTimeAxis || profile.xProvenance === "time" ? "time"
    : profile.xProvenance === "named" || profile.monotonicX ? "ordered" : "unordered"
  const yField = profile.primary.y
  const values = profile.data.map((row) => Number(row[yField])).filter(Number.isFinite)
  const signed = values.some((value) => value < 0) && values.some((value) => value > 0)
  const named = Object.keys(profile.fields ?? {}).some((field) => /delta|change|diff/i.test(field))
  const shape = {
    kind: "table",
    rows: profile.rowCount,
    x,
    repeatedX: Boolean(profile.hasRepeatedX),
    measures: profile.candidates.y.filter((candidate) => candidate.field !== (numericX ? xField : undefined)).length,
    signedChanges: signed || named,
    categoryFields: profile.candidates.category.length,
    categories: profile.categoryCount ?? 0,
    series: profile.seriesCount ?? 0
  }
  if (numericX && profile.uniqueXCount !== undefined) shape.distinctX = profile.uniqueXCount
  const distinct = profile.candidates.y.find((candidate) => candidate.field === yField)?.distinctCount
  if (distinct !== undefined) shape.distinctValues = distinct
  return shape
}

describe("recommendations against Semiotic 3's expert picks", () => {
  it("agree at the measured rate on the charts Semiotic 4 draws", () => {
    const drawn = new Map(registry.charts.filter((chart) => chart.source).map((chart) => [chart.source.component, chart.id]))
    const outcomes = { agree: [], disagree: [], honestRefusal: [], offeredWhereNoneFits: [], notDrawn: [] }
    for (const fixture of CANONICAL_FIXTURES) {
      const expected = (fixture.expected ?? []).filter((component) => drawn.has(component)).map((component) => drawn.get(component))
      if (!fixture.expectsNoFit && !expected.length) {
        // The expert's picks are all charts Semiotic 4 does not draw yet.
        outcomes.notDrawn.push(fixture.name)
        continue
      }
      let profile
      try {
        profile = profileData(fixture.data, { rawInput: fixture.rawInput })
      } catch {
        outcomes.honestRefusal.push(fixture.name)
        continue
      }
      const answer = tool("recommend", {
        version: 1,
        data: shapeOf(profile),
        charts: [...drawn.values()],
        limit: 3,
        ...(fixture.intent && { intent: { purpose: { intents: [{ id: fixture.intent }] } } })
      })
      const top = answer.recommendations.map((pick) => pick.chart)
      if (fixture.expectsNoFit) outcomes[top.length ? "offeredWhereNoneFits" : "honestRefusal"].push(fixture.name)
      else outcomes[expected.some((id) => top.includes(id)) ? "agree" : "disagree"].push(fixture.name)
    }
    const count = Object.fromEntries(Object.entries(outcomes).map(([key, names]) => [key, names.length]))
    // Measured on 2026-12-04. A change here is a change in recommendation
    // quality and needs a reason.
    expect({ count, disagree: outcomes.disagree, offeredWhereNoneFits: outcomes.offeredWhereNoneFits }).toEqual({
      count: { agree: 19, disagree: 0, honestRefusal: 0, offeredWhereNoneFits: 0, notDrawn: 9 },
      disagree: [],
      offeredWhereNoneFits: []
    })
  })
})
