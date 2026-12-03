import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { families, type Family } from "./fixtures.mts"

const network = families.filter(
  (f) => !["axis-labels", "annotations", "physics"].includes(f)
)
const hierarchy: Family[] = ["tree", "cluster", "partition", "orbit", "treemap"]
const orders: Family[] = ["arc", "radial", "chord", "matrix"]
const flow: Family[] = ["layered-dag", "sankey", "circular", "process"]
const paths: [RegExp, readonly Family[]][] = [
  [/^network\/src\/families\/treemap_optimal\.rs$/, ["treemap"]],
  [/^network\/src\/families\/disk_clearance\.rs$/, ["force", "orbit"]],
  [/^network\/src\/families\/orders_optimal\.rs$/, orders],
  [
    /^network\/src\/families\/hierarchy_optimal\.rs$/,
    ["tree", "cluster", "partition"]
  ],
  [/^network\/src\/families\/hierarchy\.rs$/, hierarchy],
  [/^network\/src\/circlepack_optimal\.rs$/, ["circlepack"]],
  [/^network\/src\/dag_optimal\.rs$/, ["layered-dag", "sankey"]],
  [/^network\/src\/process_\w+\.rs$/, ["process"]],
  [/^network\/src\/(circular_optimal|returns)\.rs$/, ["circular"]],
  [/^network\/src\/(flow_scene|graph|search)\.rs$/, flow],
  [
    /^network\/src\/(lib|main|author|families|goals|motion_routes|transfer_totals)\.rs$/,
    network
  ],
  [/^network\/src\/families\/(geometry|measure|supplied)\.rs$/, network],
  [/^network\/(Cargo\.(toml|lock)|examples\/network_author\.rs)$/, network],
  [
    /^physics\/(src\/(lib|motion|placement)\.rs|examples\/physics_feed\.rs|Cargo\.(toml|lock))$/,
    ["physics"]
  ],
  [/^static\/src\/annotation_placement\.rs$/, ["annotations"]],
  [/^chart-core\/src\/axis_labels\.rs$/, ["axis-labels"]],
  [/^chart-core\/src\/frames\/branch_placement\.rs$/, ["tree", "cluster"]],
  [/^chart-core\/src\/frames\/flow_ports\.rs$/, ["sankey", "circular"]],
  [
    /^chart-core\/(Cargo\.(lock|toml)|src\/(collection_feed|lib|layout_kernel|object|publication|wire|frames)\.rs)$/,
    families
  ],
  [
    /^static(-wasm)?\/(src\/lib\.rs|Cargo\.(toml|lock))$/,
    ["axis-labels", "annotations"]
  ]
]

// Existing surfaces outside the mathematical layout kernels. Adding a solver or
// new production module in a governed crate needs reviewed fixture registration.
const otherRuntime =
  /^(?:(?:cli|retention|motion|scatter|wasm)\/|static\/(?:examples\/|src\/(?:count|feed|input|line_stream|row_window|scene|svg|time_plot|transaction|main)\.rs$|src\/line_stream\/(?:journal_core|journal_tables|rollback_tests|stream_state)\.rs$)|chart-core\/src\/bin\/frames\.rs$|physics\/src\/main\.rs$)/
export function affected(files: string[]) {
  const required = new Set<Family>()
  for (const file of files) {
    const prefix = "experiments/semiotic-4/"
    if (!file.startsWith(prefix)) continue
    const relative = file.slice(prefix.length)
    if (
      ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml"].includes(relative)
    ) {
      families.forEach((f) => required.add(f))
      continue
    }
    if (!relative.startsWith("crates/")) continue
    const path = relative.slice(7)
    if (
      /^[^/]+\/(tests|benches)\//.test(path) ||
      !/\.(rs|toml|lock)$/.test(path)
    )
      continue
    const mapping = paths.find(([regex]) => regex.test(path))
    if (mapping) mapping[1].forEach((f) => required.add(f))
    else if (!otherRuntime.test(path))
      throw Error(
        "unclassified solver crate requires reviewed corpus coverage: " + path
      )
  }
  return families.filter((f) => required.has(f))
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const shas = process.argv.slice(2)
  if (shas.length !== 2 || shas.some((s) => !/^[a-f0-9]{40}$/.test(s)))
    throw Error("expected exact base and head Git commit SHAs")
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8"
  }).trim()
  const files = execFileSync(
    "git",
    [
      "-C",
      root,
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      ...shas,
      "--",
      "experiments/semiotic-4"
    ],
    { encoding: "utf8" }
  ).split("\0")
  const result = affected(files)
  // The network dispatcher is shared by all optimal profiles. A new dispatch
  // tag needs its own corpus case even if it is added to an existing file.
  const dispatcher = "experiments/semiotic-4/crates/network/src/author.rs"
  if (files.includes(dispatcher)) {
    const source = execFileSync(
      "git",
      ["-C", root, "show", shas[1] + ":" + dispatcher],
      { encoding: "utf8" }
    )
    for (const [, tag] of source.matchAll(/"([a-z][a-z0-9-]*)-optimal"/g)) {
      const family = tag === "dag" ? "layered-dag" : tag
      if (!network.includes(family as Family))
        throw Error("unclassified WASM profile: " + tag)
    }
  }
  console.log(result.join(","))
}
