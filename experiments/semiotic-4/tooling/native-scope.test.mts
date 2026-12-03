import assert from "node:assert/strict"
import test from "node:test"
import { nativeInput, requiredForPr } from "./native-scope.mjs"

test("scope includes the shared Rust, v3, MCP and dependency graph", () => {
  for (const path of [".node-version", "package-lock.json", "tsconfig.declarations.json",
    "server/bounded-render-worker.cjs", "spec/config.json", "src/vendor/d3-pack-enclose.ts",
    "ai/mcp-native-render.ts", "scripts/lib/mcp-bundle-freshness.cjs",
    "experiments/semiotic-4/rust-toolchain.toml", "experiments/semiotic-4/crates/chart-core/src/semantic.rs",
    "experiments/semiotic-4/packages/browser/src/worker-policy.ts",
    ".github/workflows/semiotic-4-native-scope.yml", "experiments/semiotic-4/tooling/native-scope.mjs"]) {
    for (const kind of ["downloads", "mcp"]) assert.equal(nativeInput(kind, path), true, kind + " " + path)
  }
})

test("native and image inputs trigger their jobs, unrelated documentation skips both", () => {
  const cases = [
    ["experiments/semiotic-4/packages/animation/src/svg-marks.ts", true, false],
    ["experiments/semiotic-4/bindings/python/semiotic_native/__init__.py", true, false],
    ["experiments/semiotic-4/examples/snapshot-compile.json", true, false],
    ["experiments/semiotic-4/packages/snapshot/src/index.ts", true, false],
    ["experiments/semiotic-4/scripts/annotation-math-entry.mjs", true, false],
    [".github/workflows/semiotic-4-delivery.yml", true, false],
    ["deploy/v4-native/Dockerfile.dockerignore", false, true],
    ["deploy/cloud-run-nightly/prepare-runtime-manifest.mjs", false, true],
    [".github/workflows/semiotic-4-container.yml", false, true],
    ["README.md", false, false],
    ["docs/src/blog/post.md", false, false]
  ] as const
  for (const [path, downloads, mcp] of cases) {
    assert.equal(nativeInput("downloads", path), downloads, path)
    assert.equal(nativeInput("mcp", path), mcp, path)
  }
  assert.throws(() => requiredForPr("mcp", "origin/main", "HEAD"), /exact/)
  assert.throws(() => nativeInput("unknown", "README.md"), /Unknown/)
})
