// Keep contracts/limits.md equal to the caps in the Rust and TypeScript sources.
//
//   node scripts/check-limits.mjs            verify the page
//   node scripts/check-limits.mjs --write    regenerate its table from source
//
// A row names where its value is defined. The value is read from that source,
// so the page cannot drift, and a cap-named constant or a limit refusal code
// that no row accounts for fails the check until someone states what happens
// past it.
import assert from "node:assert/strict"
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const experiment = fileURLToPath(new URL("..", import.meta.url))
const pagePath = join(experiment, "contracts/limits.md")

// A source is one of
//   { file, name }       a named constant in one file
//   { file, literal }    a number captured by a pattern, where the source has no name for it
//   { within, name }     a named constant wherever it is declared under a directory
// `uses` names files whose constants a definition refers to.
// Every source of a row must give the same value. `refuses` lists the codes or
// messages a caller receives; each must occur in the sources that were scanned.
export const registry = [
  {
    area: "Headless chart geometry",
    rows: [
      { what: "Input bytes per chart solve", sources: [{ file: "crates/chart-solvers/src/lib.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes", refuses: ["request exceeds 2 MiB", "inputTooLarge"], past: "The browser mount reports the sentence and the native tools the code." },
      { what: "Observations per point or sample solve, or rows in a series matrix", sources: [{ file: "crates/chart-solvers/src/lib.rs", name: "MAX_ROWS" }],
        refuses: ["too many points", "too many samples", "matrix dimensions exceed budget", "solverLimit"], past: "The browser mount reports the sentence and the native tools the code." },
      { what: "Marks returned by a chart solve", sources: [{ file: "crates/chart-solvers/src/lib.rs", name: "MAX_MARKS" }],
        refuses: ["scene mark limit exceeded", "solverLimit"], past: "The browser mount reports the sentence and the native tools the code." },
      { what: "Structured key text per chart scene", sources: [{ file: "crates/chart-solvers/src/lib.rs", name: "MAX_KEY_BYTES" }],
        unit: "bytes", refuses: ["scene key budget exceeded", "solverLimit"], past: "The browser mount reports the sentence and the native tools the code." }
    ]
  },
  {
    area: "Native geographic snapshots",
    rows: [
      { what: "Authored nodes or projected marks", sources: [{ file: "crates/static/src/solver/camera.rs", name: "MAX_MARKS" }],
        refuses: ["invalidInput"] },
      { what: "Vertices in authored or projected geometry", sources: [{ file: "crates/static/src/solver/camera.rs", name: "MAX_VERTICES" }],
        refuses: ["invalidInput"] },
      { what: "Route and segment checks for point labels", sources: [{ file: "crates/static/src/solver/geo/paint.rs", name: "MAX_ROUTE_TESTS" }],
        refuses: ["outputTooLarge"] }
    ]
  },
  {
    area: "Request and response size",
    rows: [
      {
        what: "Network layout request, any profile",
        sources: [{ file: "crates/network/src/lib.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["input exceeds 512 KiB"]
      },
      {
        what: "Physics request",
        sources: [{ file: "crates/physics/src/lib.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["input exceeds 512 KiB"]
      },
      {
        what: "Frame declaration",
        sources: [{ file: "crates/chart-core/src/frames.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["frame declaration exceeds 512 KiB"]
      },
      {
        what: "Scatter request or live command",
        sources: [
          { file: "crates/cli/src/lib.rs", name: "MAX_INPUT_BYTES" },
          { within: "packages", name: "MAX_INPUT_BYTES" }
        ],
        unit: "bytes",
        refuses: ["inputTooLarge"]
      },
      {
        what: "Line, bar, count or time chart request, each push, and each continuity request",
        sources: [{ file: "crates/static/src/lib.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["inputTooLarge"]
      },
      {
        what: "Histogram, heatmap or waterfall drawing: its request with the owner's snapshot, and each receipt. Also each chart furniture request",
        sources: [{ file: "crates/static/src/semantic/rect.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["inputTooLarge"]
      },
      {
        what: "Axis label request",
        sources: [{ file: "crates/chart-core/src/axis_labels.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["invalidInput"]
      },
      {
        what: "Motion command",
        sources: [{ file: "crates/motion/src/lib.rs", name: "MAX_INPUT_BYTES" }],
        unit: "bytes",
        refuses: ["motionInputTooLarge"]
      },
      {
        what: "Any response, and a compiled snapshot artifact",
        sources: [
          { file: "crates/chart-core/src/wire.rs", name: "MAX_OUTPUT_BYTES" },
          { within: "packages", name: "MAX_OUTPUT_BYTES" },
          { within: "packages", name: "MAX_ARTIFACT_BYTES" }
        ],
        unit: "bytes",
        refuses: ["outputTooLarge", "artifact-too-large"],
        past: "A response is refused before its buffer grows past the limit, so nothing partial is returned. The snapshot player refuses a larger artifact before parsing it."
      }
    ]
  },
  {
    area: "Rows, identities and pages",
    rows: [
      {
        what: "Charts standing at once in one shared engine instance",
        sources: [{ file: "crates/chart-core/src/lib.rs", name: "MAX_CHARTS" }],
        refuses: ["unknownChart"],
        past: "Each module of chart-feeds counts its own charts, and a disposed chart frees its place for the next."
      },
      {
        what: "Scatter rows in a request, and the retained window",
        sources: [{ file: "crates/cli/src/lib.rs", name: "MAX_ROWS" }],
        refuses: ["tooManyRows", "capacityLimit"],
        past: "A live window larger than this cannot be requested; a smaller window evicts its oldest rows by design."
      },
      {
        what: "Handles one live scatter session assigns to string source IDs",
        sources: [
          { file: "crates/cli/src/live.rs", name: "MAX_SOURCE_HANDLES" },
          { within: "packages", name: "MAX_SOURCE_HANDLES" }
        ],
        refuses: ["identityLimit"],
        past: "A name holds a handle only while its record is in the window, so the names held at once are bounded by the window. The command that would take the next handle is refused."
      },
      {
        what: "Commands in one live scatter request",
        sources: [{ file: "crates/cli/src/live.rs", name: "MAX_COMMANDS" }],
        refuses: ["tooManyCommands"]
      },
      {
        what: "Accepted commands in one session (the revision counter)",
        sources: [{ within: "packages", name: "MAX_U32" }],
        refuses: ["revisionOverflow"],
        past: "Later commands are refused. A revision number is never reused."
      },
      {
        what: "Line or bar rows in a request",
        sources: [
          { file: "crates/static/src/input.rs", literal: /parsed\.len\(\) > ([0-9_]+)/g },
          { file: "crates/static/src/input.rs", literal: /capacity\.is_some_and\(\|n\| !\(1\.\.=([0-9_]+)\)/g }
        ],
        refuses: ["tooManyRows", "invalidCapacity"]
      },
      {
        what: "Source cells in a view comparison",
        sources: [{ file: "crates/chart-core/src/interaction.rs", literal: /1\.\.=([0-9_]+)\)\.contains\(&n\)/g }],
        refuses: ["invalidAnalogyRow"], past: "Rows must be nonempty and the same length."
      },
      ...["shown", "questions", "annotations"].map((name, i) => ({
        what: ["Shown marks", "Questions", "Optional annotations"][i] + " in a view comparison",
        sources: [{ file: "crates/chart-core/src/interaction.rs", literal: new RegExp(name + "\\.len\\(\\) > ([0-9_]+)", "g") }],
        refuses: ["invalidAnalogySize"]
      })),
      {
        what: "Bits of magnitude per coefficient or reduced result in a view comparison",
        sources: [{ file: "crates/chart-core/src/interaction.rs", literal: /SAFE_COEFFICIENT: i128 = \(1 << ([0-9_]+)\)/g }],
        refuses: ["invalidAnalogyRow", "analogyOverflow"], past: "Arithmetic never rounds a certificate to fit."
      },
      {
        what: "Candidate visits plus reserved membership checks for one combined continuity filter",
        sources: [{ file: "crates/chart-core/src/interaction.rs", name: "MAX_FILTER_WORK" }],
        refuses: ["filterWorkLimit"]
      },
      {
        what: "Histogram, heatmap or waterfall rows in a request, a push or the retained window",
        sources: [{ file: "crates/static/src/count.rs", name: "MAX_ROWS" }],
        refuses: ["rowLimit"]
      },
      {
        what: "Bins on one axis, and cells in a heatmap",
        sources: [{ file: "crates/static/src/count.rs", name: "MAX_CELLS" }],
        refuses: ["invalidBins"]
      },
      {
        what: "Time chart rows in one push, and its retained window",
        sources: [
          { file: "crates/static/src/time_plot.rs", literal: /batch\.len\(\) > ([0-9_]+)/g },
          { file: "crates/static/src/time_plot.rs", literal: /\(1\.\.=([0-9_]+)\)\.contains\(&capacity\)/g }
        ],
        refuses: ["tooManyRows", "invalidCapacityOrPlot"]
      },
      {
        what: "Line events held for late arrival, rows an aggregation retains, and source IDs its windows name",
        sources: [{ file: "crates/static/src/line_stream.rs", name: "LIMIT" }],
        refuses: ["tooManyHeldEvents", "invalidAggregation", "tooManyContributors"]
      },
      {
        what: "Hopping windows per event, including rounded boundaries",
        sources: [{ file: "crates/static/src/line_stream.rs", name: "MAX_OVERLAP" }],
        refuses: ["invalidAggregation", "unrepresentableWindow"]
      },
      {
        what: "Capacity of the retention owner module",
        sources: [{ file: "crates/retention/examples/retention_owner.rs", name: "LIMIT" }],
        past: "Refused: `retention_open` and a resize command return status 1 and change nothing."
      },
      {
        what: "Rows in one page of a semantic scene (default)",
        sources: [{ file: "crates/chart-core/src/semantic.rs", name: "DEFAULT_PAGE" }],
        past: "Paged: the reader asks for the next offset. Nothing is dropped."
      },
      {
        what: "Rows in one page of a semantic scene (largest a caller may ask for)",
        sources: [{ file: "crates/chart-core/src/semantic.rs", name: "MAX_PAGE" }],
        refuses: ["invalidPageSize"]
      },
      {
        what: "Tied rows cited by one extreme answer",
        sources: [{ file: "packages/communication/answer.mjs", name: "MAX_TIED_CITATIONS" }],
        past: "Truncated with a count: the answer states how many rows tie and that the first of them are cited."
      },
      {
        what: "Groups compared by average, median and shape in one insight request",
        sources: [{ file: "packages/communication/patterns.mjs", name: "MAX_DISTRIBUTIONS" }],
        refuses: ["TOO_MANY_GROUPS"]
      },
      {
        what: "Groups compared by correlation in one insight request",
        sources: [{ file: "packages/communication/patterns.mjs", name: "MAX_CORRELATIONS" }],
        refuses: ["TOO_MANY_GROUPS"]
      },
      {
        what: "Items or top-level branches compared in one insight request",
        sources: [{ file: "packages/communication/patterns.mjs", name: "MAX_ITEMS" }],
        refuses: ["TOO_MANY_GROUPS"]
      },
      {
        what: "Series compared in one insight request",
        sources: [{ file: "packages/communication/patterns.mjs", name: "MAX_SERIES" }],
        refuses: ["TOO_MANY_GROUPS"]
      },
      {
        what: "Evenly spaced steps in one cycle that a trend insight looks for",
        sources: [{ file: "packages/communication/patterns.mjs", name: "MAX_PERIOD" }],
        past: "Not looked for: a longer cycle is not reported."
      },
      {
        what: "Decimal digits between the largest and smallest amount in one insight request",
        sources: [{ file: "packages/communication/exact.mjs", name: "MAX_DIGITS" }],
        refuses: ["NUMBER_SPAN"]
      },
      {
        what: "Rows the accessible table shows at once",
        sources: [{ within: "packages", name: "TABLE_PAGE_SIZE" }],
        past: "Paged: the table gains previous and next controls. Every row stays reachable."
      }
    ]
  },
  {
    area: "Network layouts",
    rows: [
      {
        what: "Nodes in a flow layout request (DAG, Sankey, process, circular)",
        sources: [{ file: "crates/network/src/lib.rs", name: "MAX_NODES" }],
        refuses: ["expected 1..128 nodes and at most 256 edges"]
      },
      {
        what: "Links in a network request",
        sources: [{ file: "crates/network/src/lib.rs", name: "MAX_EDGES" }],
        refuses: ["expected 1..128 nodes and at most 256 edges", "use 1..64 nodes and at most 256 edges"]
      },
      {
        what: "Nodes in a network family request (tree, cluster, partition, treemap, circlepack, orbit, force, arc, radial, chord, matrix)",
        sources: [{ file: "crates/network/src/families.rs", name: "MAX_FAMILY_NODES" }],
        refuses: ["use 1..64 nodes and at most 256 edges"]
      },
      {
        what: "Leaves in an ordered circle packing",
        sources: [{ file: "crates/network/src/circlepack_optimal.rs", literal: /q\.nodes\.len\(\) > ([0-9_]+)/g }],
        refuses: ["expected 1..128 flat circlepack leaves, zero edges, width 1..4096 and clearance 0..128"]
      },
      {
        what: "Candidate layouts supplied for ranking",
        sources: [{ file: "crates/network/src/families/supplied.rs", literal: /input\.candidates\.len\(\) > ([0-9_]+)/g }],
        refuses: ["the first of 1..128 candidates must match authored"]
      },
      {
        what: "Search budget an author may request (`budget`, and `searchBudget` for process and ordered layouts)",
        sources: [{ file: "crates/network/src/lib.rs", name: "MAX_BUDGET" }],
        refuses: ["budget must be 1..100000", "expected kind process-optimal and searchBudget in 0..100000", "searchBudget must be in 0..100000"]
      },
      {
        what: "Search budget for DAG, Sankey and hierarchy order (`searchBudget`)",
        sources: [
          { file: "crates/network/src/dag_optimal.rs", literal: /input\.search_budget > ([0-9_]+)/g },
          { file: "crates/network/src/families/hierarchy_optimal.rs", literal: /req\.search_budget > ([0-9_]+)/g }
        ],
        refuses: ["expected dag-optimal with searchBudget in 0..1000000", "searchBudget must be 0..1000000"]
      },
      {
        what: "Scoring work in one request, whatever budget was asked for",
        sources: [{ file: "crates/network/src/lib.rs", name: "MAX_TERM_VISITS" }],
        past: "Falls back: the search stops there. The result reports the bounds it reached and is not marked optimal or exhaustive."
      },
      {
        what: "Process lanes, or matrix vertices, solved by the exact subset table",
        sources: [{ file: "crates/network/src/process_dp.rs", name: "MAX_DP_NODES" }],
        past: "Falls back: a larger input gets a lower bound and a budgeted improvement search. It is reported optimal only when the two meet, as they do for a path forest of any size."
      },
      {
        what: "Table states across independent process components",
        sources: [
          {
            file: "crates/network/src/process_components.rs",
            name: "MAX_COMPONENT_STATES",
            uses: ["crates/network/src/process_dp.rs"]
          }
        ],
        past: "Falls back: the components are not solved separately and the request is treated as one graph."
      },
      {
        what: "Mutually conflicting nodes in one DAG column solved exactly",
        sources: [{ file: "crates/network/src/dag_optimal.rs", name: "COMPONENT_LIMIT" }],
        past: "Falls back: a larger group is ordered by insertion, and refinement then tries to close the gap within `searchBudget`. The result reports `optimal: false` with the remaining gap unless its bounds meet. `method` names the route that answered."
      }
    ]
  },
  {
    area: "Physics",
    rows: [
      {
        what: "Bodies",
        sources: [{ file: "crates/physics/src/lib.rs", name: "MAX_BODIES" }],
        refuses: ["expected 1..64 bodies"]
      },
      {
        what: "Simulated ticks",
        sources: [{ file: "crates/physics/src/lib.rs", name: "MAX_TICKS" }],
        refuses: ["ticks must be in 0..120 and budget in 1..100000"]
      },
      {
        what: "Placement evaluations an author may request (`budget`)",
        sources: [{ file: "crates/physics/src/lib.rs", name: "MAX_EVALUATIONS" }],
        refuses: ["ticks must be in 0..120 and budget in 1..100000"]
      },
      {
        what: "Board width or height, in integer units",
        sources: [{ file: "crates/physics/src/lib.rs", name: "MAX_EXTENT" }],
        refuses: ["board dimensions must be in 2..4096"]
      },
      {
        what: "Alternative positions per body",
        sources: [{ file: "crates/physics/src/lib.rs", name: "MAX_ALTERNATIVES" }],
        refuses: ["invalid alternatives or fixed body velocity on {}"]
      },
      {
        what: "Scoring work in one placement search",
        sources: [{ file: "crates/physics/src/placement.rs", name: "MAX_TERM_VISITS" }],
        past: "Falls back: the search stops there and the result is not marked `exhaustive`."
      },
      {
        what: "Rows in a pile chart source",
        sources: [{ file: "crates/physics/src/charts.rs", name: "MAX_SOURCE_ROWS" }],
        refuses: ["expected at most 4096 pile rows"]
      }
    ]
  },
  {
    area: "Axis labels and annotations",
    rows: [
      {
        what: "Candidate tick plans in one axis request",
        sources: [{ file: "crates/chart-core/src/axis_labels.rs", name: "MAX_PLANS" }],
        refuses: ["invalidInput"]
      },
      {
        what: "Labels in one tick plan",
        sources: [{ file: "crates/chart-core/src/axis_labels.rs", name: "MAX_LABELS_PER_PLAN" }],
        refuses: ["invalidInput"]
      },
      {
        what: "Labels across all plans",
        sources: [{ file: "crates/chart-core/src/axis_labels.rs", name: "MAX_TOTAL_LABELS" }],
        refuses: ["invalidInput"]
      },
      {
        what: "Annotation labels to place, and labels already reserved",
        sources: [{ file: "crates/static/src/annotation_placement.rs", name: "MAX_LABELS" }],
        refuses: ["annotationLimit"]
      },
      {
        what: "Data rectangles an annotation must avoid",
        sources: [{ file: "crates/static/src/annotation_placement.rs", name: "MAX_OBSTACLES" }],
        refuses: ["annotationLimit"]
      },
      {
        what: "Annotation coordinates, sizes and gap, in integer units",
        sources: [{ file: "crates/static/src/annotation_placement.rs", name: "MAX_EXTENT" }],
        refuses: ["invalidAnnotationGeometry"]
      }
    ]
  },
  {
    area: "Chart furniture",
    rows: [
      {
        what: "Axes around one chart, counting one beside each panel of a matrix",
        sources: [{ file: "crates/static/src/scene/frame.rs", name: "MAX_AXES" }],
        refuses: ["frameLimit"]
      },
      {
        what: "Labels along one band axis",
        sources: [{ file: "crates/static/src/scene/frame.rs", name: "MAX_BAND_LABELS" }],
        refuses: ["frameLimit"]
      },
      {
        what: "Tick values a request names for one numeric axis, or the count of round ones it asks for",
        sources: [
          { file: "crates/static/src/scene/ticks.rs", name: "MAX_TICKS" },
          { file: "packages/host-core/src/furniture-request.ts", name: "MAX_TICKS" }
        ],
        refuses: ["frameLimit"]
      },
      {
        what: "Records in the recipe of a settled view, and the units it draws of them",
        sources: [{ file: "packages/layout-feed/settled-view.mjs", name: "MAX_UNITS" }],
        refuses: ["Settled view limit exceeded"]
      },
      {
        what: "Ingredients, products and balance columns in the still view of a Crucible recipe",
        sources: [{ file: "packages/layout-feed/settled-view.mjs", name: "MAX_SANKEY_NODES" }, { file: "crates/network/src/lib.rs", name: "MAX_NODES" }],
        refuses: ["Settled view limit exceeded"]
      },
      {
        what: "Flows in the still view of a Crucible recipe",
        sources: [{ file: "packages/layout-feed/settled-view.mjs", name: "MAX_SANKEY_FLOWS" }, { file: "crates/network/src/lib.rs", name: "MAX_EDGES" }],
        refuses: ["Settled view limit exceeded"]
      },
      {
        what: "Amount in one flow of that view",
        sources: [
          { file: "packages/layout-feed/settled-view.mjs", name: "MAX_SANKEY_AMOUNT" },
          { file: "crates/network/src/graph.rs", literal: /\(1\.\.=([0-9_]+)\)\.contains\(&edge\.value\)/g }
        ],
        refuses: ["Settled view limit exceeded"]
      },
      {
        what: "Height of the packed still view of a collision swarm",
        sources: [{ file: "packages/layout-feed/settled-view.mjs", name: "MAX_SWARM_HEIGHT" }],
        unit: "pixels",
        past: "The view tries smaller disks, then draws each reading at its measured place on its group's line instead of packing them."
      },
      {
        what: "Search steps asked of the packing for that view",
        sources: [{ file: "packages/layout-feed/settled-view.mjs", name: "MAX_SWARM_WORK" }],
        past: "The view tries smaller disks, then draws each reading at its measured place on its group's line instead of packing them."
      },
      {
        what: "Days in a calendar view",
        sources: [{ file: "packages/layout-feed/calendar-view.mjs", name: "MAX_DAYS" }],
        refuses: ["Calendar day limit exceeded"]
      },
      {
        what: "Threshold zones of a value view",
        sources: [{ file: "packages/layout-feed/value-view.mjs", name: "MAX_THRESHOLDS" }],
        refuses: ["Value threshold limit exceeded"]
      },
      {
        what: "Readings of a range view",
        sources: [{ file: "packages/layout-feed/range-view.mjs", name: "MAX_READINGS" }],
        refuses: ["Range reading limit exceeded"]
      },
      {
        what: "Fields of a scatterplot matrix, which mounts a chart for every pair of them",
        sources: [{ file: "packages/layout-feed/scatterplot-matrix-view.mjs", name: "MAX_MATRIX_FIELDS" }],
        refuses: ["Scatterplot matrix field limit exceeded"]
      },
      {
        what: "Rows of a scatterplot matrix",
        sources: [{ file: "packages/layout-feed/scatterplot-matrix-view.mjs", name: "MAX_MATRIX_ROWS" }],
        refuses: ["Scatterplot matrix row limit exceeded"]
      },
      {
        what: "Points across the plots of a scatterplot matrix: its rows times its ordered pairs of fields",
        sources: [{ file: "packages/layout-feed/scatterplot-matrix-view.mjs", name: "MAX_MATRIX_POINTS" }],
        refuses: ["Scatterplot matrix point limit exceeded"],
        past: "Six fields take 1,000 rows, five take 1,500 and four take 2,500."
      },
      {
        what: "Characters of a failure's reason in a chart placeholder",
        sources: [{ file: "packages/layout-feed/placeholder.mjs", name: "MAX_REASON" }],
        past: "The reason is cut and ends with an ellipsis. The error that was thrown is unchanged."
      },
      {
        what: "Series a chart colors, whether or not its legend lists them",
        sources: [{ file: "crates/static/src/scene/frame.rs", name: "MAX_SERIES" }],
        refuses: ["frameLimit"]
      },
      {
        what: "Series legend rows above the plot",
        sources: [{ file: "crates/static/src/scene/frame.rs", name: "LEGEND_ROWS" }],
        past: "Counted: the legend lists the entries that fit and ends with how many it left out. Every series keeps its color. Heatmap color scales wrap to as many rows as there are stops."
      },
      {
        what: "Labels a mount places itself, such as the spokes of a radar",
        sources: [{ file: "crates/static/src/scene/frame.rs", name: "MAX_NOTES" }],
        refuses: ["frameLimit"]
      },
      {
        what: "Records tested against style rules, and values colored along a ramp",
        sources: [{ file: "crates/static/src/scene/frame.rs", name: "MAX_RECORDS" }],
        refuses: ["frameLimit"]
      }
    ]
  },
  {
    area: "Motion",
    rows: [
      {
        what: "Marks in a frame, and removals in a patch",
        sources: [{ file: "crates/motion/src/geometry.rs", name: "MAX_MARKS" }],
        refuses: ["tooManyMotionMarks"]
      },
      {
        what: "Path vertices across all marks",
        sources: [{ file: "crates/motion/src/lib.rs", literal: /vertices > ([0-9_]+)/g }],
        refuses: ["tooManyMotionVertices"]
      },
      {
        what: "Magnitude of a mark coordinate or size",
        sources: [{ file: "crates/motion/src/geometry.rs", name: "MAX_COORD" }],
        refuses: ["invalidMotionMark"]
      },
      {
        what: "Per-ID colour overrides in a motion configuration",
        sources: [{ file: "crates/motion/src/config.rs", literal: /IdMap<String, ([0-9_]+)>/g }],
        refuses: ["invalidMotionCommand"]
      },
      {
        what: "Per-ID data states in a motion configuration",
        sources: [{ file: "crates/motion/src/config.rs", literal: /IdMap<DataState, ([0-9_]+)>/g }],
        refuses: ["invalidMotionCommand"]
      },
      {
        what: "Per-ID timings in a transition",
        sources: [{ file: "crates/motion/src/config.rs", literal: /IdMap<Object<MarkTiming>, ([0-9_]+)>/g }],
        refuses: ["invalidMotionCommand"]
      },
      {
        what: "Distance steps in a transition's travel",
        sources: [{ file: "crates/motion/src/config.rs", literal: /\(1\.\.=([0-9_]+)\)\.contains\(&self\.steps\.len\(\)\)/g }],
        refuses: ["invalidTravel"]
      },
      {
        what: "Particles drawn in one frame",
        sources: [
          { file: "crates/motion/src/geometry.rs", name: "CAP" },
          { file: "crates/motion/src/lib.rs", literal: /particles\.len\(\) == ([0-9_]+)/g }
        ],
        past: "Truncated: no further particles are emitted for that frame. Marks are unaffected."
      },
      {
        what: "Marks that keep a trail history",
        sources: [{ file: "crates/motion/src/lib.rs", literal: /self\.trails\.len\(\) >= ([0-9_]+)/g }],
        past: "Truncated: a mark beyond this count draws without a trail."
      },
      {
        what: "Removed marks that animate their exit in one update",
        sources: [{ file: "crates/motion/src/lib.rs", literal: /removed\.len\(\) > ([0-9_]+)/g }],
        past: "Truncated: the remaining removals leave at once, without an exit transition."
      }
    ]
  },
  {
    area: "Themes",
    rows: [
      {
        what: "Style rules",
        sources: [
          { file: "crates/chart-core/src/theme/rules.rs", name: "MAX_RULES" },
          { file: "packages/layout-feed/scatterplot-matrix-view.mjs", name: "MAX_STYLE_RULES" }
        ],
        refuses: ["tooManyRules"]
      },
      {
        what: "Tokens in a theme after flattening",
        sources: [{ file: "crates/chart-core/src/theme/resolve.rs", name: "MAX_TOKENS" }],
        refuses: ["tooManyTokens"]
      },
      {
        what: "Named modes",
        sources: [{ file: "crates/chart-core/src/theme/resolve.rs", name: "MAX_MODES" }],
        refuses: ["tooManyModes"]
      },
      {
        what: "Diagnostics in a resolved theme report",
        sources: [{ file: "crates/chart-core/src/theme/resolve.rs", name: "MAX_DIAGNOSTICS" }],
        past: "Truncated: the report keeps the first findings and omits later ones without a marker. A report this long is not a complete audit."
      },
      {
        what: "Stripes drawn in one textured mark",
        sources: [{ file: "crates/chart-core/src/theme/texture.rs", name: "MAX_STRIPES" }],
        past: "Falls back: the stripe spacing doubles until the mark needs no more than this."
      },
      {
        what: "Cells drawn in one textured mark",
        sources: [{ file: "crates/chart-core/src/theme/texture.rs", name: "MAX_CELLS" }],
        past: "Falls back: the cell pitch doubles until the mark needs no more than this."
      }
    ]
  },
  {
    area: "Intent",
    rows: [
      {
        what: "Analytical intents in a purpose",
        sources: [{ file: "crates/chart-core/src/intent/model.rs", name: "MAX_INTENTS" }],
        refuses: ["tooMany"]
      },
      {
        what: "Bytes of UTF-8 in a rationale, reason, act, decision context or use",
        sources: [{ file: "crates/chart-core/src/intent/model.rs", name: "MAX_TEXT_BYTES" }],
        refuses: ["tooLong"]
      },
      {
        what: "Bytes of UTF-8 in an intent ID, a chart key or an audience name",
        sources: [{ file: "crates/chart-core/src/intent/model.rs", name: "MAX_KEY_BYTES" }],
        refuses: ["tooLong"]
      },
      {
        what: "Allowed uses, and prohibited uses",
        sources: [{ file: "crates/chart-core/src/intent/model.rs", name: "MAX_USES" }],
        refuses: ["tooMany"]
      },
      {
        what: "Charts an audience names under familiarity, and under targets",
        sources: [{ file: "crates/chart-core/src/intent/model.rs", name: "MAX_AUDIENCE_ENTRIES" }],
        refuses: ["tooMany"]
      },
      {
        what: "Yes/no questions in a progressive recommendation",
        sources: [{ file: "crates/chart-core/src/intent/recommend.rs", name: "MAX_QUESTIONS" }],
        refuses: ["invalidField"]
      },
      {
        what: "Bytes in one recommendation request",
        sources: [{ file: "crates/chart-core/src/intent/recommend.rs", name: "MAX_INPUT_BYTES" }],
        refuses: ["inputTooLarge"]
      },
      {
        what: "Charts listed in one recommendation",
        sources: [{ file: "crates/chart-core/src/intent/recommend.rs", name: "MAX_RECOMMENDATIONS" }],
        refuses: ["invalidField"],
        past: "A `limit` above this is refused. Without a `limit` the answer lists five."
      },
      {
        what: "Stretch picks listed in one recommendation",
        sources: [{ file: "crates/chart-core/src/intent/recommend.rs", name: "MAX_STRETCH" }],
        past: "Truncated: the answer keeps the highest-scoring picks."
      }
    ]
  },
  {
    area: "Frames and compiled snapshots",
    rows: [
      {
        what: "Layers one view can declare",
        sources: [{ file: "crates/chart-core/src/frames.rs", literal: /layers\.len\(\) > ([0-9_]+)/g }],
        refuses: ["a view can describe up to 128 layers"]
      },
      {
        what: "Width or height of a compiled snapshot size",
        sources: [{ file: "crates/cli/src/compiler.rs", name: "MAX_DIMENSION" }],
        refuses: ["viewportOutOfRange"]
      }
    ]
  },
  {
    area: "Counters",
    rows: [
      {
        what: "Late-event, sequence and window counters, and window sums",
        value: "the width of the counter",
        refuses: ["lateCountOverflow", "sequenceOverflow", "windowCountOverflow", "windowSumOverflow", "numericOverflow"],
        past: "Arithmetic never wraps and never returns a non-finite number."
      }
    ]
  }
]

// Cap-named constants that are not limits on a caller, with the reason.
export const notCaps = {
  "crates/network/src/flow_scene.rs:MAX_HALF_RIBBON": "drawing constant: half the widest ribbon",
  "crates/chart-core/src/theme/sizes.rs:CAP": "drawing constant: the largest share of a plot's short side one radius or stroke takes",
  "crates/cli/src/compiler.rs:MAX_BYTES": "alias of chart-core's MAX_OUTPUT_BYTES",
  "crates/network/src/lib.rs:MAX_SAFE_INTEGER": "exact-integer bound for JSON numbers, stated in the page's prose",
  "crates/static/src/annotation_placement.rs:MAX_SAFE_INTEGER": "exact-integer bound for JSON numbers, stated in the page's prose",
  "crates/physics/src/placement.rs:MAX_SAFE_INTEGER": "exact-integer bound for JSON numbers, stated in the page's prose"
}

const capName = /(?:^|_)(?:MAX|LIMIT|CAP|CAPACITY|BUDGET)(?:_|$)|_PAGE(?:_SIZE)?$/
const refusal =
  /"((?:[a-z][A-Za-z]*)?(?:TooLarge|TooMany[A-Za-z]*|Limit|OutOfRange|Overflow)|tooMany[A-Z][A-Za-z]*)"/g

export function declarations(source, rust) {
  const pattern = rust
    ? /^[ \t]*(?:pub(?:\([a-z]+\))?[ \t]+)?const[ \t]+([A-Z][A-Z0-9_]*)[ \t]*:[ \t]*[A-Za-z0-9_]+[ \t]*=[ \t]*([^;]+);/gm
    : /^[ \t]*(?:export[ \t]+)?const[ \t]+([A-Z][A-Z0-9_]*)[ \t]*(?::[ \t]*number[ \t]*)?=[ \t]*([^;\n]+)/gm
  const found = new Map()
  for (const [, name, expression] of source.matchAll(pattern))
    if (!found.has(name)) found.set(name, expression.trim())
  return found
}

// Integer and float literals, names declared in the same file, and
// `* + - << **` with parentheses. Enough for every cap in the sources, and no more.
export function evaluate(expression, scope = new Map(), depth = 0) {
  assert(depth < 8, "constant refers to itself: " + expression)
  const tokens =
    expression.match(
      /0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d*)?(?:e\d+)?(?:_?(?:[iuf]\d+|[iu]size))?|[A-Za-z_][A-Za-z0-9_:]*|<<|\*\*|[-+*()]/g
    ) ?? []
  assert.equal(
    tokens.join(""),
    expression.replace(/\s+/g, ""),
    "unsupported constant expression: " + expression
  )
  let at = 0
  const primary = () => {
    const token = tokens[at++]
    if (token === "(") {
      const value = shift()
      assert.equal(tokens[at++], ")", "unbalanced: " + expression)
      return value
    }
    if (token === "-") return -primary()
    if (/^[A-Za-z_]/.test(token ?? "")) {
      const known = scope.get(token)
      assert(known !== undefined, "unknown constant " + token + " in " + expression)
      return evaluate(known, scope, depth + 1)
    }
    const digits = (token ?? "")
      .replace(/_?(?:[iuf]\d+|[iu]size)$/, "")
      .replaceAll("_", "")
    const value = Number(digits.endsWith(".") ? digits + "0" : digits)
    assert(digits !== "" && Number.isFinite(value), "not a number in " + expression)
    return value
  }
  const power = () => {
    const base = primary()
    return tokens[at] === "**" ? (at++, base ** power()) : base
  }
  const product = () => {
    let value = power()
    while (tokens[at] === "*") at++, (value *= power())
    return value
  }
  const sum = () => {
    let value = product()
    while (tokens[at] === "+" || tokens[at] === "-")
      value += tokens[at++] === "+" ? product() : -product()
    return value
  }
  function shift() {
    let value = sum()
    while (tokens[at] === "<<") at++, (value *= 2 ** sum())
    return value
  }
  const value = shift()
  assert.equal(at, tokens.length, "trailing input in " + expression)
  assert(Number.isSafeInteger(value) || !Number.isInteger(value), "inexact: " + expression)
  return value
}

export function format(value, unit) {
  if (unit === "bytes") {
    for (const [size, label] of [[1024 * 1024, "MiB"], [1024, "KiB"]])
      if (value % size === 0) return (value / size).toLocaleString("en-US") + " " + label
  }
  return value.toLocaleString("en-US")
}

function walk(directory, keep, out = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (["target", "dist", "node_modules", "tests", "benches"].includes(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) walk(path, keep, out)
    else if (keep(entry.name)) out.push(path)
  }
  return out
}

export function readSources(root = experiment) {
  const files = new Map()
  const add = (directory, keep, rust) => {
    for (const path of walk(join(root, directory), keep))
      files.set(relative(root, path).replaceAll("\\", "/"), {
        rust,
        text: readFileSync(path, "utf8")
      })
  }
  add("crates", (name) => name.endsWith(".rs"), true)
  add(
    "packages",
    (name) =>
      /\.(?:ts|mts|mjs)$/.test(name) &&
      !/\.test\.|\.d\.m?ts$|^check-/.test(name),
    false
  )
  return files
}

// Returns the generated block and every way the registry and the sources disagree.
export function audit(files, rows = registry, excluded = notCaps) {
  const errors = []
  const used = new Set()
  const sections = []
  for (const { area, rows: list } of rows) {
    const lines = []
    for (const row of list) {
      const values = []
      const defined = new Set()
      for (const source of row.sources ?? []) {
        const candidates = source.within
          ? [...files.keys()].filter(
              (path) =>
                path.startsWith(source.within + "/") &&
                declarations(files.get(path).text, files.get(path).rust).has(source.name)
            )
          : [source.file]
        if (!candidates.length || candidates.some((path) => !files.has(path))) {
          errors.push(
            row.what + ": no source for " + (source.name ?? source.literal) +
              " in " + (source.within ?? source.file)
          )
          continue
        }
        for (const path of candidates) {
          const { text, rust } = files.get(path)
          const scope = declarations(text, rust)
          for (const other of source.uses ?? [])
            for (const [name, expression] of declarations(files.get(other)?.text ?? "", true))
              if (!scope.has(name)) scope.set(name, expression)
          try {
            if (source.name) {
              const expression = scope.get(source.name)
              assert(expression !== undefined, source.name + " is not declared in " + path)
              values.push(evaluate(expression, scope))
              used.add(path + ":" + source.name)
            } else {
              const matches = [...text.matchAll(source.literal)]
              assert(matches.length, "pattern " + source.literal + " matches nothing in " + path)
              for (const match of matches) values.push(evaluate(match[1]))
            }
            defined.add(path)
          } catch (error) {
            errors.push(row.what + ": " + error.message)
          }
        }
      }
      if (new Set(values).size > 1)
        errors.push(row.what + ": sources disagree (" + [...new Set(values)].join(", ") + ")")
      for (const text of row.refuses ?? [])
        if (![...files.values()].some((file) => file.text.includes('"' + text + '"')))
          errors.push(row.what + ": no source emits `" + text + "`")
      const refused = row.refuses?.length
        ? "Refused: " +
          row.refuses.map((text) => "`" + text.replace(/ \{\}$/, " …") + "`").join(", ") +
          "."
        : ""
      const value = values.length ? format(values[0], row.unit) : row.value
      if (value === undefined) errors.push(row.what + ": no value")
      if (!refused && !row.past) errors.push(row.what + ": nothing said about what happens past it")
      lines.push(
        "| " +
          [
            row.what,
            value,
            [refused, row.past].filter(Boolean).join(" "),
            [...defined]
              .sort()
              .map((path) => "[`" + path.replace(/^(crates|packages)\//, "") + "`](../" + path + ")")
              .join(", ")
          ].join(" | ") +
          " |"
      )
    }
    sections.push(
      ["### " + area, "", "| Limit | Value | Past the limit | Defined in |", "| --- | --- | --- | --- |", ...lines].join("\n")
    )
  }
  const table = sections.join("\n\n")
  for (const [path, { text, rust }] of files) {
    for (const name of declarations(text, rust).keys()) {
      const key = path + ":" + name
      if (capName.test(name) && !used.has(key) && !(key in excluded))
        errors.push(
          "cap " + name + " in " + path +
            " is not on the page: add a row to the registry in scripts/check-limits.mjs, or list it in notCaps with the reason"
        )
    }
    if (rust)
      for (const [, code] of text.matchAll(refusal))
        if (!table.includes("`" + code + "`"))
          errors.push(
            "refusal `" + code + "` in " + path +
              " is not on the page: name it in the row for the limit that raises it"
          )
  }
  for (const key of Object.keys(excluded)) {
    const [path, name] = key.split(":")
    const file = files.get(path)
    if (!file || !declarations(file.text, file.rust).has(name))
      errors.push("notCaps lists " + key + ", which no longer exists")
  }
  return { table, errors: [...new Set(errors)] }
}

const markers = ["<!-- limits:begin -->", "<!-- limits:end -->"]
export function block(page) {
  const start = page.indexOf(markers[0])
  const end = page.indexOf(markers[1])
  assert(start >= 0 && end > start, "contracts/limits.md lost its generated block")
  return {
    body: page.slice(start + markers[0].length, end).trim(),
    replace: (body) =>
      page.slice(0, start + markers[0].length) + "\n" + body + "\n" + page.slice(end)
  }
}

export function check(root = experiment, write = false) {
  const { table, errors } = audit(readSources(root))
  const path = join(root, "contracts/limits.md")
  let page = readFileSync(path, "utf8")
  if (write && !errors.length) {
    page = block(page).replace(table)
    writeFileSync(path, page)
  }
  if (block(page).body !== table)
    errors.push(
      "contracts/limits.md differs from the sources: run node scripts/check-limits.mjs --write"
    )
  return errors
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const errors = check(experiment, process.argv[2] === "--write")
  if (errors.length) {
    console.error(errors.join("\n"))
    process.exit(1)
  }
  const count = registry.reduce((n, { rows }) => n + rows.length, 0)
  console.log("Verified " + count + " limits in " + relative(experiment, pagePath) + " against their sources.")
}
