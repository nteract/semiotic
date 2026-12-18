import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"

// These paths are the shipping inputs to the lab's extraction, replay and policy
// checks. Solver registration remains the separate graduation gate's responsibility.
export function formalPath(path: string) {
  if (
    path === ".github/workflows/semiotic-4-lanes.yml" ||
    /^src\/components\/stream\/(?:workerAdmission\.(?:js|d\.ts)|moduleWorkerSession\.ts|physics\/PhysicsWorkerClient\.ts)$/.test(
      path
    )
  )
    return true
  if (
    /^(?:\.cargo\/config(?:\.toml)?|experiments\/\.cargo\/config(?:\.toml)?)$/.test(
      path
    )
  )
    return true
  const prefix = "experiments/semiotic-4/"
  if (!path.startsWith(prefix)) return false
  const file = path.slice(prefix.length)
  return (
    /^(?:Cargo\.(?:toml|lock)|rust-toolchain\.toml|graduation\/provenance\.json)$/.test(
      file
    ) ||
    /^crates\/(?:network|physics|motion)\/(?:src\/|Cargo\.(?:toml|lock)$)/.test(
      file
    ) ||
    /^crates\/(?:scatter\/src\/(?:observation(?:_domain)?|projection)|retention\/src\/lib|chart-core\/src\/(?:publication|axis_labels|frames(?:\/[^/]+)?|layout_kernel)|static\/src\/(?:annotation_placement|count|row_window|time_plot|feed|line_stream(?:\/[^/]+)?|transaction))\.rs$/.test(
      file
    ) ||
    /^packages\/(?:browser\/src\/(?:worker-policy|worker-post|frame-policy|worker|worker-entry|worker-protocol)\.ts|layout-feed\/(?:attachment|engine|transaction|index|treemap-view|rect-view|measures)\.mjs|stream-primitives\/retention\.mjs|(?:angular|react|vue)\/src\/attachment\.mjs)$/.test(
      file
    ) ||
    /^packages\/communication\/(?:grounding|answer|answer-scene)\.mjs$/.test(file) ||
    /^graduation\/(?:native|affected|treemap-family)\.mts$/.test(file) ||
    ["scripts/check-treemap-adaptive.mts", "fixtures/network/treemap-adaptive.json"].includes(file) ||
    ["tooling/formal-scope.mts", "tooling/check-wall.mts", "tooling/grounding-provenance.json"].includes(file) ||
    file === "crates/retention/examples/retention_owner.rs"
  )
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [base, head] = process.argv.slice(2)
  if (![base, head].every((s) => /^[a-f0-9]{40}$/.test(s)))
    throw Error("Expected two exact commit SHAs")
  const files = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", base, head],
    { encoding: "utf8" }
  ).split("\0")
  console.log(files.some(formalPath))
}
