import { spawn } from "node:child_process"
import { accessSync, existsSync } from "node:fs"
import { resolve } from "node:path"
import { createInterface } from "node:readline"
import { pathToFileURL } from "node:url"
import { families, registeredFamilies, headlessManifest, type RegisteredFamily } from "./fixtures.mts"

type Suite = [string, string, RegisteredFamily[], string[]]
const suites: Suite[] = [
  ["chart-solvers", "properties", ["chart-solvers"], [
    "proportional_encodings_preserve_ratios",
    "swarms_keep_source_y_and_disjoint_disks"
  ]],
  [
    "chart-core",
    "axis_labels",
    ["axis-labels"],
    ["certificate_agrees_with_all_subsets"]
  ],
  [
    "chart-core",
    "branch_placement",
    ["tree", "cluster"],
    ["placements_attain_small_lattice_optimum"]
  ],
  [
    "chart-core",
    "flow_ports",
    ["sankey", "circular"],
    ["minimum_crossings_equal_unavoidable_endpoint_inversions"]
  ],
  [
    "static",
    "annotation_certificates",
    ["annotations"],
    ["certificate_agrees_with_each_of_eight_positions"]
  ],
  [
    "network",
    "clearance_certificates",
    ["force", "orbit"],
    ["force_and_orbit_scale_satisfies_all_pairs_and_borders"]
  ],
  [
    "network",
    "layered_certificates",
    ["layered-dag", "sankey"],
    ["certified_bounds_enclose_every_legal_dag_or_sankey_order"]
  ],
  // The refinement pass has no replay checker yet. Until it does, this
  // property is what stands between a refined bound and a wrong one.
  [
    "network",
    "dag_refine",
    ["layered-dag", "sankey"],
    ["refined_bounds_enclose_the_exhaustive_optimum"]
  ],
  [
    "network",
    "order_certificates",
    [
      "arc",
      "radial",
      "chord",
      "matrix",
      "process",
      "tree",
      "cluster",
      "partition"
    ],
    [
      "order_certificates_hold_over_every_four_node_permutation",
      "process_primal_and_bellman_certificate_agree_with_all_orders",
      "hierarchy_bound_holds_for_every_sibling_reversal"
    ]
  ],
  [
    "network",
    "process_inventory",
    ["process"],
    ["inventory_matches_minimum_stock_and_timed_strips"]
  ],
  [
    "network",
    "returns",
    ["circular"],
    ["circular_allocation_has_valid_primal_and_dual_witnesses"]
  ],
  [
    "network",
    "treemap_adaptive",
    ["treemap"],
    ["adaptive_preserves_every_leaf_and_the_selected_minimum"]
  ],
  [
    "network",
    "shelf_certificates",
    ["circlepack", "treemap"],
    [
      "circle_shelves_are_feasible_and_minimum_height",
      "treemap_strips_tile_the_viewport_and_attain_the_lower_bound"
    ]
  ],
  [
    "physics",
    "optimizer",
    ["physics"],
    ["finite_placement_certificate_encloses_cartesian_optimum"]
  ]
]
const suitePath = ([crate, target]: Suite) =>
  "crates/" + crate + "/tests/" + target + ".rs"
export function checkerFamilies(files: string[]) {
  const paths = new Set(files)
  const enrolled = suites
    .filter((s) => paths.has("experiments/semiotic-4/" + suitePath(s)))
    .flatMap((s) => s[2])
  return registeredFamilies.filter((f) => enrolled.includes(f))
}
export function assertObserved(
  name: string,
  status: number | null,
  passed: number,
  completed: boolean
) {
  if (status !== 0 || !completed || passed < 10_000)
    throw Error(
      name +
        " executed " +
        passed +
        " successful proptest cases (minimum 10,000), libtest completion=" +
        completed +
        ", exit=" +
        status
    )
}

async function runProperty(root: string, suite: Suite, name: string) {
  const [crate, target] = suite
  const env: NodeJS.ProcessEnv = { ...process.env, PROPTEST_VERBOSE: "2" }
  // Read the case count that the contributor gets from cargo test.
  delete env.PROPTEST_CASES
  const child = spawn(
    "cargo",
    [
      "test",
      "--locked",
      ...(crate === "chart-core" ? ["--features", "frames"] : []),
      "--manifest-path",
      "crates/" + crate + "/Cargo.toml",
      "--test",
      target,
      name,
      "--",
      "--exact",
      "--nocapture"
    ],
    { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] }
  )
  const completed = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject)
    child.once("close", resolve)
  })
  let passed = 0,
    finished = false
  const diagnostics: string[] = []
  const remember = (line: string) => {
    if (diagnostics.length >= 24) diagnostics.shift()
    diagnostics.push(line)
  }
  async function read(stream: NodeJS.ReadableStream) {
    for await (const line of createInterface({
      input: stream,
      crlfDelay: Infinity
    })) {
      if (line === "proptest: Test case passed") passed++
      else if (line === "test " + name + " ... ok") finished = true
      else if (!line.startsWith("proptest: ")) remember(line)
    }
  }
  const [status] = await Promise.all([
    completed,
    read(child.stdout),
    read(child.stderr)
  ])
  try {
    assertObserved(name, status, passed, finished)
  } catch (e) {
    console.error(diagnostics.join("\n"))
    throw e
  }
  console.log(name, passed)
}
async function main() {
  const [dir, csv] = process.argv.slice(2)
  if (!dir || !csv) throw Error("expected experiment directory and family list")
  const active = existsSync(resolve(dir, headlessManifest)) ? registeredFamilies : families
  const selected: readonly RegisteredFamily[] = csv === "all" ? active : (csv.split(",") as RegisteredFamily[])
  if (selected.some((f) => !registeredFamilies.includes(f)))
    throw Error("unknown native property family")
  const root = resolve(dir)
  const jobs = suites.filter((s) => s[2].some((f) => selected.includes(f)))
  if (!jobs.length) throw Error("missing registered native property suite")
  for (const suite of jobs) {
    // Registration precedes the implementation. Require the property as soon
    // as either the protected checkout or the candidate has the solver.
    const sources = suite[1] === "treemap_adaptive"
      ? ["crates/network/src/families/treemap_adaptive.rs"]
      : suite[1] === "process_inventory"
        ? ["crates/network/src/process_inventory.rs", "crates/network/src/delivery/process.rs"]
        : []
    if (sources.length && !sources.some(path =>
      existsSync(resolve(root, path)) || existsSync(new URL("../" + path, import.meta.url))
    )) continue
    accessSync(resolve(root, suitePath(suite)))
    for (const name of suite[3]) await runProperty(root, suite, name)
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await main()
