import assert from "node:assert/strict"
import test from "node:test"
import { handbookInput, runtimeInput, scope, scopeForPr } from "./deep-scope.mjs"

const experiment = "experiments/semiotic-4/"

test("anything the deep jobs build, pack or run needs the deep lane", () => {
  for (const path of [
    "crates/static/src/scene.rs", "crates/physics/src/placement.rs", "crates/network/tests/dag_refine.rs",
    "Cargo.toml", "Cargo.lock", "rust-toolchain.toml", "package.json",
    "packages/host-core/src/keyboard.ts", "packages/react/src/static.ts", "packages/layout-feed/rect-view.mjs",
    "scripts/check-static-host.mjs", "scripts/vendor-core.mjs", "tooling/xtask/src/main.rs", "tooling/deep-scope.mjs",
    "examples/frameworks/feeds/react/App.tsx", "fixtures/theme-v1.json", "bindings/snapshot-embed.ts",
    "contracts/static-chart.schema.json", "contracts/frame-vocabulary.json",
    // Not recognised as prose or policy, so it runs the lane.
    "new-directory/anything.txt"
  ]) assert.equal(runtimeInput(experiment + path), true, path)
  for (const path of [".github/workflows/semiotic-4.yml", ".github/v4-browser-shell.sh", ".node-version",
    "scripts/check-playwright-version-alignment.mjs", ".cargo/config.toml", "experiments/.cargo/config"])
    assert.equal(runtimeInput(path), true, path)
})

test("prose, graduation policy and the rest of the repository do not", () => {
  for (const path of [
    experiment + "README.md", experiment + "contracts/host-core.md", experiment + "examples/stream-updates/README.md",
    experiment + "graduation/thresholds.json", experiment + "graduation/scorecard.mts",
    "README.md", "src/components/charts/xy/LineChart.tsx", "docs/src/v4/catalog.js", "package.json",
    ".github/workflows/semiotic-4-lanes.yml", ".github/workflows/semiotic-4-graduation.yml"
  ]) assert.equal(runtimeInput(path), false, path)
})

test("the handbook job follows its own sources and always accompanies the deep lane", () => {
  for (const path of ["ai/schema.json", "docs/src/v4/catalog.js", experiment + "contracts/host-core.md", experiment + "contracts/theme.schema.json",
    "scripts/prepare-v4-docs.mjs", "scripts/lib/v4-docs-routes.mjs", "scripts/check-v4-docs-coverage.mjs",
    "scripts/lib/check-v4-runtime.mjs", "scripts/lib/v4-runtime-build.mjs", "scripts/lib/v4-runtime-renders.mjs",
    "scripts/package-v4-handbook.mjs", "vite.docs.config.mjs"]) assert.equal(handbookInput(path), true, path)
  for (const path of ["docs/src/blog/post.md", experiment + "README.md", "scripts/prepare-v3-docs.mjs"])
    assert.equal(handbookInput(path), false, path)

  assert.deepEqual(scope([]), { deep: false, docs: false })
  assert.deepEqual(scope(["README.md", experiment + "graduation/README.md"]), { deep: false, docs: false })
  assert.deepEqual(scope([experiment + "contracts/limits.md"]), { deep: false, docs: true })
  assert.deepEqual(scope(["README.md", experiment + "packages/snapshot/src/index.ts"]), { deep: true, docs: true })
  // One runtime path among many prose paths is enough.
  assert.deepEqual(scope([experiment + "README.md", experiment + "crates/cli/src/chart.rs", "docs/src/v4/catalog.js"]),
    { deep: true, docs: true })
})

test("a pull request is classified from two exact commits", () => {
  assert.throws(() => scopeForPr("origin/main", "HEAD"), /exact/)
  assert.throws(() => scopeForPr("a".repeat(40)), /exact/)
})
