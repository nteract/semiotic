import { buildShared } from "./vendor-core.mjs"
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import { fileURLToPath } from "node:url"

const root = new URL("../", import.meta.url)
const dist = new URL("packages/layout-feed/dist/", root)
const owners = [
  { example: "network_author", name: "network-author", cargo: ["-p", "semiotic4-network"] },
  { example: "physics_feed", name: "physics-feed", cargo: ["-p", "semiotic4-physics"] },
  { example: "time_plot", name: "time-plot", cargo: ["-p", "semiotic4-static"] },
  { example: "count_feed", name: "count-feed", cargo: ["-p", "semiotic4-static"] },
  { example: "rect_view", name: "rect-view", cargo: ["-p", "semiotic4-static"] }
]
mkdirSync(dist, { recursive: true })
// This folder holds this package's engines and the frame vocabulary. A partial build keeps the engines an
// earlier build made and nothing else, so no file from an earlier layout of the package can be packed.
const engines = [...owners.map(({ name }) => name), "chart-solvers", "record-index"].map(name => name + ".wasm")
for (const file of readdirSync(dist)) if (!engines.includes(file)) rmSync(new URL(file, dist), { recursive: true, force: true })
copyFileSync(new URL("contracts/frame-vocabulary.json", root), new URL("frame-vocabulary.json", dist))
// The modules import the shared core and the animation client from the package they depend on.
buildShared()
for (const { example, name, cargo } of owners) {
  const treemap = name === "network-author" && process.argv.includes("--treemap")
  if (process.argv.includes("--plots-only") && !treemap && name !== "time-plot" && name !== "count-feed" && name !== "rect-view") continue
  execFileSync("cargo", ["build", "--locked", "--release", ...cargo, "--example", example, "--target", "wasm32-unknown-unknown"], {
    cwd: fileURLToPath(root), stdio: "inherit"
  })
  const binary = new URL(`target/wasm32-unknown-unknown/release/examples/${example}.wasm`, root)
  copyFileSync(binary, new URL(name + ".wasm", dist))
  copyFileSync(binary, new URL("target/" + name + ".wasm", root))
}

if (!process.argv.includes("--plots-only") || process.argv.includes("--maps")) {
  execFileSync("cargo", ["build", "--locked", "--release", "--lib", "-p", "semiotic4-chart-solvers", "--target", "wasm32-unknown-unknown"],
    { cwd: fileURLToPath(root), stdio: "inherit" })
  copyFileSync(new URL("target/wasm32-unknown-unknown/release/semiotic4_chart_solvers.wasm", root), new URL("chart-solvers.wasm", dist))
}

// The record index that linked charts read is the static chart engine built without its drawing: a quarter
// of the bytes. A page fetches it when it first links charts. It is built in a folder of its own, because
// cargo names both builds semiotic_static_wasm.wasm and this one must never stand in for the whole engine.
execFileSync("cargo", ["build", "--locked", "--release", "-p", "semiotic-static-wasm", "--no-default-features",
  "--target", "wasm32-unknown-unknown", "--target-dir", "target/record-index"], { cwd: fileURLToPath(root), stdio: "inherit" })
copyFileSync(new URL("target/record-index/wasm32-unknown-unknown/release/semiotic_static_wasm.wasm", root), new URL("record-index.wasm", dist))
