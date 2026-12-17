import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { BaseSequencer, createVitest } from "vitest/node"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const config = resolve(root, "vitest.config.mts")

test("Vitest coverage and UI packages match the locked test runner", () => {
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"))
  const { packages } = JSON.parse(
    readFileSync(resolve(root, "package-lock.json"), "utf8")
  )
  const version = packages["node_modules/vitest"].version
  for (const name of ["@vitest/coverage-v8", "@vitest/ui"]) {
    assert.equal(manifest.devDependencies[name], version, `${name} manifest pin`)
    assert.equal(packages[""].devDependencies[name], version, `${name} lock pin`)
    assert.equal(packages[`node_modules/${name}`].version, version, `${name} version`)
    assert.equal(
      packages[`node_modules/${name}`].peerDependencies.vitest,
      version,
      `${name} runner peer`
    )
  }
})

test("every Node test suite under scripts/ is run by some npm script", () => {
  const { scripts } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"))
  // Paths and single-level globs that npm scripts hand to a test runner.
  const patterns = Object.values(scripts)
    .flatMap((command) => command.match(/scripts\/[^\s"'&|;]+\.test\.[cm]?[jt]s/g) ?? [])
    .map(
      (pattern) =>
        new RegExp(
          `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`
        )
    )
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory())
        return entry.name === "fixtures" || entry.name === "node_modules"
          ? []
          : walk(path)
      return /\.test\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : []
    })
  const unrun = walk(resolve(root, "scripts"))
    .filter((path) =>
      /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)["']node:test["']/.test(
        readFileSync(path, "utf8")
      )
    )
    .map((path) => relative(root, path).split("\\").join("/"))
    .filter((path) => !patterns.some((pattern) => pattern.test(path)))
  assert.deepEqual(
    unrun,
    [],
    "Vitest skips node:test files, so each one must be listed in an npm script (for example test:release-infrastructure)"
  )
})

test("Vitest discovery excludes Node test suites while retaining script unit tests", async () => {
  const ctx = await createVitest("test", { root, config, watch: false })
  try {
    const cachedTest = resolve(root, ".parcel-cache/workspace/src/example.test.ts")
    for (const project of ctx.projects) {
      assert.equal(
        project.matchesTestGlob(cachedTest),
        false,
        `${project.name} must ignore cached workspaces`
      )
    }
    const specs = await ctx.globTestSpecifications()
    const nodeTests = specs.filter((spec) =>
      /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)["']node:test["']/.test(
        readFileSync(spec.moduleId, "utf8")
      )
    )
    assert.deepEqual(
      nodeTests.map((spec) => spec.moduleId),
      [],
      "Node test suites must run via node --test, outside Vitest's browser environment"
    )
    assert(
      specs.some((spec) =>
        spec.moduleId.endsWith("/scripts/network-atlas/acceptance.test.tsx")
      )
    )
    const corpus = specs.filter((spec) =>
      spec.moduleId.endsWith("/src/components/server/consumer-contracts.test.tsx")
    )
    assert.equal(corpus.length, 1, "Consumer contracts must be discovered exactly once")
    assert.equal(corpus[0].project.name, "unit")
  } finally {
    await ctx.close()
  }
})

test("heavy physics simulations run serially without losing or duplicating shard coverage", async () => {
  const ctx = await createVitest("test", { root, config, watch: false })
  try {
    const specs = await ctx.globTestSpecifications()
    const paths = specs.map((spec) => spec.moduleId).sort()
    assert.equal(new Set(paths).size, paths.length)

    const simulationPaths = [
      resolve(root, "src/components/stream/physics/PhysicsConfinement.test.ts"),
      resolve(
        root,
        "src/components/stream/physics/PhysicsReducedMotionSettle.test.ts"
      ),
      resolve(root, "src/components/charts/physics/EventDropLiveRuntime.test.ts"),
      resolve(root, "src/components/charts/physics/PhysicsReducedMotion.test.tsx"),
      resolve(root, "src/components/charts/physics/PhysicsCharts.server.test.tsx"),
      resolve(root, "docs/src/pages/examples/emitterPlaygroundModel.test.ts")
    ].sort()
    const simulations = specs.filter((spec) =>
      simulationPaths.includes(spec.moduleId)
    )
    assert.deepEqual(
      simulations.map((spec) => spec.moduleId).sort(),
      simulationPaths
    )
    const project = simulations[0].project
    assert(simulations.every((spec) => spec.project === project))
    assert.equal(project.name, "physics-simulations")
    assert.deepEqual(
      specs
        .filter((spec) => spec.project === project)
        .map((spec) => spec.moduleId)
        .sort(),
      simulationPaths
    )
    assert.equal(project.config.maxWorkers, 1)
    assert.equal(project.config.fileParallelism, false)
    assert.equal(project.config.testTimeout, 60_000)
    assert.equal(
      ctx.projects.find((p) => p.name === "unit").config.testTimeout,
      5_000
    )
    assert(specs.some((spec) => spec.project !== project))
    assert(
      specs.every(
        (spec) =>
          spec.project === project ||
          spec.project.config.sequence.groupOrder <
            project.config.sequence.groupOrder
      )
    )

    // Compare actual discovery with the unpartitioned suite, using the same
    // exclusions. Moving a file between projects must never drop its coverage.
    const baseline = await createVitest("test", {
      root,
      config: false,
      watch: false,
      exclude: ctx.config.exclude
    })
    try {
      const expected = await baseline.globTestSpecifications()
      assert.deepEqual(paths, expected.map((spec) => spec.moduleId).sort())
    } finally {
      await baseline.close()
    }

    const shards = []
    for (let index = 1; index <= 2; index++) {
      const sequencer = new BaseSequencer({
        config: { ...ctx.config, shard: { index, count: 2 } }
      })
      shards.push(...(await sequencer.shard(specs)))
    }
    assert.deepEqual(shards.map((spec) => spec.moduleId).sort(), paths)
  } finally {
    await ctx.close()
  }
})

test("benchmarks run in one project and run each benchmark file once", async () => {
  const ctx = await createVitest("test", {
    root,
    config,
    watch: false,
    benchmarkOnly: true
  })
  try {
    const specs = await ctx.globTestSpecifications()
    assert.equal(new Set(specs.map((spec) => spec.project)).size, 1)
    assert(specs.every((spec) => spec.project.config.benchmark.enabled))
    const expected = readdirSync(resolve(root, "benchmarks/unit"))
      .filter((file) => file.endsWith(".bench.ts"))
      .map((file) => resolve(root, "benchmarks/unit", file))
      .sort()
    assert.deepEqual(specs.map((spec) => spec.moduleId).sort(), expected)
    assert(specs.length > 0)
    assert.equal(new Set(specs.map((spec) => spec.moduleId)).size, specs.length)
    assert(specs.every((spec) => spec.moduleId.endsWith(".bench.ts")))
  } finally {
    await ctx.close()
  }
})
