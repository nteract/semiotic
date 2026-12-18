import { buildAnimation } from "./build-animation.mjs"
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

const root = new URL("../", import.meta.url)
const dist = new URL("packages/layout-feed/dist/", root)
mkdirSync(dist, { recursive: true })
copyFileSync(new URL("contracts/frame-vocabulary.json", root), new URL("frame-vocabulary.json", dist))
execFileSync("tsc", ["-p", "packages/layout-feed/tsconfig.json"], { cwd: fileURLToPath(root), stdio: "inherit" })
const owners = [
  { example: "network_author", name: "network-author", cargo: ["-p", "semiotic4-network"] },
  { example: "physics_feed", name: "physics-feed", cargo: ["-p", "semiotic4-physics"] },
  { example: "time_plot", name: "time-plot", cargo: ["-p", "semiotic4-static"] },
  { example: "count_feed", name: "count-feed", cargo: ["-p", "semiotic4-static"] },
  { example: "rect_view", name: "rect-view", cargo: ["-p", "semiotic4-static"] }
]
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

buildAnimation(fileURLToPath(dist))
for (const file of ["svg-marks.js", "svg-marks.d.ts"]) {
  copyFileSync(new URL("packages/animation/dist/" + file, root), new URL(file, dist))
}
