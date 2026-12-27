import { archiveOnly } from "../docs/src/v4/archive.js"
import { buildRuntimeAdapters } from "./lib/v4-runtime-build.mjs"
import { buildRuntimeRenders } from "./lib/v4-runtime-renders.mjs"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { buildOrchard } from "./lib/v4-orchard.mjs"
import { buildChartChoice } from "./lib/v4-chart-choice.mjs"
import { buildHandbookFlowPorts } from "./lib/v4-docs-flow-ports.mjs"
import { writeV4MachineDocs } from "./lib/v4-docs-machine.mjs"
import {
  buildHandbookBranches,
  buildHandbookDecision,
  buildHandbookFrames,
  buildHandbookIntent
} from "./lib/v4-docs-frames.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const experiment = resolve(root, "experiments/semiotic-4")
const output = resolve(experiment, "target/docs-assets")
mkdirSync(output, { recursive: true })
const chartFrames = buildHandbookFrames(experiment)
writeFileSync(resolve(output, "chart-frames.json"), JSON.stringify(chartFrames))
writeV4MachineDocs(root, output, chartFrames)
writeFileSync(resolve(output, "chart-decision.json"), JSON.stringify(buildHandbookDecision(experiment)))

execFileSync("npm", ["--prefix", "packages/browser", "run", "build"], {
  cwd: experiment,
  stdio: "inherit"
})
execFileSync("npm", ["--prefix", "packages/static-host", "run", "build"], { cwd: experiment, stdio: "inherit" })
execFileSync("node", ["scripts/pack-annotations.mjs"], { cwd: experiment, stdio: "inherit" })
for (const args of [["scripts/build-chart-feeds.mjs", "--plots-only", "--maps", "--treemap"], ["scripts/pack-chart-updates.mjs"], ["scripts/pack-treemap-adaptive.mjs"]]) {
  execFileSync("node", args, { cwd: experiment, stdio: "inherit" })
}
const cases = JSON.parse(
  readFileSync(
    resolve(experiment, "fixtures/network-author/families.json"),
    "utf8"
  )
)
const { input } = cases.find((entry) => entry.input.kind === "chord")
function authorReport(input) {
  return JSON.parse(
    execFileSync(
      "cargo",
      [
        "run",
        "--quiet",
        "--locked",
        "--release",
        "-p",
        "semiotic4-network",
        "--",
        "author"
      ],
      { cwd: experiment, input: JSON.stringify(input), encoding: "utf8" }
    )
  )
}
writeFileSync(resolve(output, "orchard.json"), JSON.stringify(await buildOrchard(experiment, authorReport)))
writeFileSync(resolve(output, "chart-choice.json"), JSON.stringify(buildChartChoice(experiment, authorReport)))
function authorScene(input) {
  const report = authorReport(input)
  return report.candidates[report.ranking.selected].scene
}
writeFileSync(
  resolve(output, "frame-branches.json"),
  JSON.stringify(buildHandbookBranches(experiment, authorReport))
)
writeFileSync(
  resolve(output, "frame-intent.json"),
  JSON.stringify(buildHandbookIntent(experiment, authorReport))
)
writeFileSync(
  resolve(output, "frame-flow-ports.json"),
  JSON.stringify(buildHandbookFlowPorts(experiment, authorReport))
)
const shipments = JSON.parse(
  readFileSync(resolve(experiment, "fixtures/frames/shipments.json"), "utf8")
)
writeFileSync(
  resolve(output, "frame-transfers.json"),
  JSON.stringify({
    sankey: authorScene({ ...shipments, kind: "circular" }),
    chord: authorScene({ ...shipments, kind: "chord" })
  })
)
const { nodes, edges } = authorScene(input)
writeFileSync(
  resolve(output, "publishing-chord.json"),
  JSON.stringify({
    nodes: nodes.map(({ id, label, path, x, y }) => ({
      id,
      label,
      path,
      x,
      y
    })),
    edges: edges.map(({ id, source, target, path, value }) => ({
      id,
      source,
      target,
      path,
      value
    }))
  })
)
const images = readdirSync(resolve(root, "docs/public/examples/og")).filter(
  (file) => file.endsWith(".png") && !archiveOnly.has("/examples/" + file.slice(0, -4))
)
writeFileSync(
  resolve(output, "gallery-images.json"),
  JSON.stringify(images.sort())
)
execFileSync("npm", ["run", "docs:api:json"], { cwd: root, stdio: "inherit" })
await buildRuntimeAdapters(root, experiment, output)
await buildRuntimeRenders(root, experiment, output)
