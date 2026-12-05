import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { families, type Family } from "./fixtures.mts"
import { extensionOnly, hasExtensionBoundary } from "./semantic-exports.mts"
import { checkerFamilies } from "./native.mts"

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
  [/^network\/src\/dag_(optimal|refine)\.rs$/, ["layered-dag", "sankey"]],
  [
    /^network\/src\/process_(components|dp|hub|optimal|paths)\.rs$/,
    ["process"]
  ],
  [/^network\/src\/(circular_optimal|returns)\.rs$/, ["circular"]],
  [/^network\/src\/(flow_scene|graph)\.rs$/, flow],
  [/^network\/src\/(lib|main|author|families|transfer_totals)\.rs$/, network],
  // Intent chooses the weights a ranked pool is compared under. The reader and
  // the ladder are measured with the network charts that consume them.
  [/^network\/src\/intent\.rs$/, network],
  [/^chart-core\/src\/intent(\.rs|\/(model|lower|receipt)\.rs)$/, network],
  [/^network\/src\/families\/(geometry|measure)\.rs$/, network],
  [/^network\/(Cargo\.(toml|lock)|examples\/network_author\.rs)$/, network],
  [
    /^physics\/(src\/(lib|motion|placement)\.rs|examples\/physics_feed\.rs|Cargo\.(toml|lock))$/,
    ["physics"]
  ],
  [/^chart-core\/build\.rs$/, families],
  [/^static\/src\/annotation_placement\.rs$/, ["annotations"]],
  [/^chart-core\/src\/axis_labels\.rs$/, ["axis-labels"]],
  // The rect scene builds label intervals and selects ticks with the axis solver.
  [/^static\/src\/scene\/rect\.rs$/, ["axis-labels"]],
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
const otherRuntime = [
  /^(chart-core|static|static-wasm)\/src\/(semantic|interaction)\.rs$/,
  /^cli\/src\/semantic\.rs$/,
  /^static\/src\/service\.rs$/,
  /^retention\/examples\/retention_owner\.rs$/,
  /^(cli|retention|motion|scatter|wasm)\/Cargo\.toml$/,
  /^cli\/src\/(chart|compiler|lib|live|main)\.rs$/,
  /^motion\/src\/(abi|config|geometry|lib|policy|bin\/motion-trace)\.rs$/,
  /^retention\/src\/lib\.rs$/,
  /^scatter\/src\/(chart|domains|engine|lib|observation|observation_domain|projection)\.rs$/,
  /^wasm\/src\/lib\.rs$/,
  /^static\/examples\/(count_feed|time_plot|time_plot_replay|support\/mod)\.rs$/,
  /^static\/src\/(count|feed|input|line_stream|row_window|scene|svg|time_plot|transaction|main)\.rs$/,
  /^static\/src\/line_stream\/(journal_core|journal_tables|rollback_tests|stream_state)\.rs$/,
  /^chart-core\/src\/bin\/(frames|intent)\.rs$/,
  // Chart recommendation ranks descriptors against a declared data shape. It
  // reads no solver, and is compiled into the native executable only.
  /^chart-core\/src\/intent\/recommend\.rs$/,
  // Theme resolution, serialization and the WASM entry point.
  /^chart-core\/src\/theme(\.rs|\/(color|compat|model|named|presets|resolve|rules|texture)\.rs)$/,
  /^static\/src\/(svg|semantic)\/rect\.rs$/,
  /^static\/examples\/rect_view\.rs$/,
  /^physics\/src\/main\.rs$/
]
const prefix = "experiments/semiotic-4/"
function compilerConfig(file: string) {
  return /^(?:\.cargo|experiments\/\.cargo|experiments\/semiotic-4(?:\/[^/]+)*\/\.cargo)\/config(?:\.toml)?$/.test(
    file
  )
}
export function affected(files: string[]) {
  const required = new Set<Family>()
  for (const file of files) {
    if (compilerConfig(file)) {
      families.forEach((f) => required.add(f))
      continue
    }
    if (!file.startsWith(prefix)) continue
    const relative = file.slice(prefix.length)
    if (
      ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml"].includes(relative)
    ) {
      families.forEach((f) => required.add(f))
      continue
    }
    // The chart-core build script compiles these registries into network intent decisions.
    if (["contracts/intent-vocabulary.json", "contracts/frame-vocabulary.json"].includes(relative)) {
      network.forEach((family) => required.add(family))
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
    else if (!otherRuntime.some((rule) => rule.test(path)))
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
  const [base, head, mode = "runtime", ...extra] = process.argv.slice(2)
  const shas = [base, head]
  if (
    extra.length ||
    shas.some((s) => !s || !/^[a-f0-9]{40}$/.test(s)) ||
    !["runtime", "proof", "migration"].includes(mode)
  )
    throw Error(
      "expected base and head Git SHAs and optional proof or migration scope"
    )
  if (mode === "migration") {
    if (base !== "c5c9c4df2df386a4f89abbe55e360745860e6159")
      throw Error("migration scope requires the historical base")
    console.log(families.join(","))
    process.exit(0)
  }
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
      "experiments/semiotic-4",
      ".cargo/config",
      ".cargo/config.toml",
      "experiments/.cargo/config",
      "experiments/.cargo/config.toml"
    ],
    { encoding: "utf8" }
  ).split("\0")
  const measurements = files.filter((file) => {
    const path = file.slice((prefix + "crates/").length)
    if (!file.startsWith(prefix + "crates/") || !hasExtensionBoundary(path))
      return true
    const read = (sha: string) =>
      execFileSync("git", ["-C", root, "show", sha + ":" + file], {
        encoding: "utf8"
      })
    return !extensionOnly(path, read(base), read(head))
  })
  const result = affected(measurements)
  for (const file of files) {
    if (!file.startsWith(prefix + "crates/") || !file.endsWith(".rs")) continue
    const path = file.slice((prefix + "crates/").length)
    if (!otherRuntime.some((rule) => rule.test(path))) continue
    const patch = execFileSync(
      "git",
      ["-C", root, "diff", "--unified=0", "--no-renames", ...shas, "--", file],
      { encoding: "utf8" }
    )
    if (/^\+(?!\+).*\bLayoutKernel\b/m.test(patch))
      throw Error(
        "new layout kernel in non-layout module needs measurement coverage: " +
          path
      )
  }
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
  console.log(
    families
      .filter(
        (f) =>
          result.includes(f) ||
          (mode === "proof" && checkerFamilies(files).includes(f))
      )
      .join(",")
  )
}
