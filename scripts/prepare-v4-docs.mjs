import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { writeV4MachineDocs } from "./lib/v4-docs-machine.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const experiment = resolve(root, "experiments/semiotic-4")
const output = resolve(experiment, "target/docs-assets")
mkdirSync(output, { recursive: true })
writeV4MachineDocs(root, output)

execFileSync("npm", ["--prefix", "packages/browser", "run", "build"], {
  cwd: experiment,
  stdio: "inherit"
})
const cases = JSON.parse(
  readFileSync(
    resolve(experiment, "fixtures/network-author/families.json"),
    "utf8"
  )
)
const { input } = cases.find((entry) => entry.input.kind === "chord")
const report = JSON.parse(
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
    {
      cwd: experiment,
      input: JSON.stringify(input),
      encoding: "utf8"
    }
  )
)
const { nodes, edges } = report.candidates[report.ranking.selected].scene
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
  (file) => file.endsWith(".png")
)
writeFileSync(
  resolve(output, "gallery-images.json"),
  JSON.stringify(images.sort())
)
execFileSync("npm", ["run", "docs:api:json"], { cwd: root, stdio: "inherit" })
