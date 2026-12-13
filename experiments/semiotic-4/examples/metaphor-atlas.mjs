// The atlas compares explicit disclosures, never a component name alone.
// A row of the experiment is a whole possible dataset. IDs are local to
// an experiment. A "proposal" is an observation contract to try.
import { assessMetaphor } from "../packages/communication/metaphors.mjs"

function product(...axes) {
  return axes.reduce((rows, values) => rows.flatMap(row => values.map(x => [...row, x])), [[]])
}
const cube = (n, domain) => product(...Array(n).fill(domain))
const total = xs => xs.reduce((a, b) => a + b, 0)
const bit = [0, 1]
const positive = [1, 2, 3]
const ratio = (a, b) => {
  let x = a, y = b
  while (y) [x, y] = [y, x % y]
  return [a / x, b / x]
}
const shares = xs => xs.flatMap(x => ratio(x, total(xs)))

function problem(id, name, domain, limit, cases, fields, views, goal) {
  const labels = Object.fromEntries(Object.entries(fields).map(([id, [label]]) => [id, label]))
  const signals = Object.fromEntries(Object.entries(fields).map(([id, [, read]]) => [id, cases.map(read)]))
  const charts = views.map(([label, columns, feature]) => ({ label, columns: columns.split(" "), feature }))
  return { id, name, domain, limit, cases, labels, signals, charts, goal }
}

// Cells are ordered 000, 001, ..., 111. Suppress one binary dimension.
export const binaryCells = cube(3, bit)
export const margins = [[0,1], [1,2], [0,2]].map(([i,j]) =>
  cube(2, bit).map(([a,b]) => binaryCells.flatMap((v, k) => v[i] === a && v[j] === b ? [k] : [])))
const project = (x, p) => margins[p].map(ids => total(ids.map(i => x[i])))
const ab = x => project(x, 0), bc = x => project(x, 1), ac = x => project(x, 2)
const triple = x => x[7]
const identity = x => x
const rows = ([a,b,c,d]) => [a+b,c+d]
const cols = ([a,b,c,d]) => [a+c,b+d]
const net = ([,b,c]) => b-c
const travel = ([,b,c]) => b+c
const paired = {
  total: ["Total", total], out: ["Source counts", rows], in: ["Destination counts", cols],
  net: ["Net movement", net], gross: ["Both crossing directions combined", travel],
  cells: ["Every ordered pair", identity]
}
const weights = x => x.slice(1)
const partition = x => x[0]
const parts = ([p,a,b,c,d]) => p === 0 ? [a+b,c+d] : p === 1 ? [a+c,b+d] : [a+d,b+c]
const levels = x => x.slice(0, 4)
const changes = ([a,b,c,d]) => [b-a,c-b,d-c]
const bins = x => [x.filter(v => v < 2).length, x.filter(v => v >= 2).length]
const sorted = x => [...x].sort((a,b) => a-b)
const sign = x => Math.sign(x[1] - x[0])
const reach = ([a,b,c]) => Boolean(c || (a && b))

export const studies = [
  problem("journeys", "Where did the journey start?", "Eight possible three-stop paths, each used zero or one time, in binary order from 000 to 111.",
    "A middle stop pools arrivals. Pair counts include multiplicity and omit row IDs. A complete journey needs a linked record or a joint count.",
    cube(8, bit), {
      total: ["Trips", total], ab: ["First two stops", ab], bc: ["Last two stops", bc],
      ac: ["Origin and final stop", ac], all: ["Visits to all three upper stops", triple],
      paths: ["All complete paths", identity]
    }, [
      ["Sankey · adjacent links", "ab bc"], ["Three pairwise heatmaps", "ab bc ac"],
      ["Flow map · endpoints only", "ac"], ["Table · one row per trip", "paths"],
      ["Pair panels + one path count", "ab bc ac all", "joint count"],
      ["Sankey + traceable paths", "ab bc paths", "linked identities"]
    ], "paths"),
  problem("profiles", "Which traits occur together?", "Three binary attributes in eight possible profiles, each present zero or one time.",
    "A scatterplot matrix here reports pair counts exactly, even for coincident points. Following its existing source IDs across panels is a stronger reading.",
    cube(8, bit), {
      total: ["Records", total], ab: ["First pair", ab], bc: ["Second pair", bc],
      ac: ["Outside pair", ac], all: ["All three traits present", triple],
      paths: ["Full profile counts", identity]
    }, [
      ["Scatterplot matrix · unlinked counts", "ab bc ac"], ["Table · profiles", "paths"],
      ["Heatmap · first pair", "ab"], ["Scatterplot matrix · joined by ID", "ab bc ac paths"],
      ["Matrix + one intersection", "ab bc ac all", "joint count"],
      ["Parallel coordinates · traceable rows", "paths", "linked identities"]
    ], "all"),
  problem("overlap", "Who belongs to all three groups?", "A fixed roster convention with eight membership patterns, including none. Each pattern has zero or one member.",
    "Three labeled group totals may double count. The denominator is disclosed. Pair panels include both membership and nonmembership.",
    cube(8, bit), {
      total: ["Population", total],
      sizes: ["Three group sizes", x => [rows(ab(x))[1],cols(ab(x))[1],cols(bc(x))[1]]],
      pairs: ["All pair intersections", x => [ab(x)[3],bc(x)[3],ac(x)[3]]],
      all: ["All three groups", triple], exactly: ["Every exclusive membership pattern", identity]
    }, [
      ["Bars + population", "sizes total"], ["Three pairwise tables", "sizes pairs total"],
      ["Table · exclusive membership", "exactly"],
      ["Intersections + one triple count", "sizes pairs total all", "joint count"],
      ["UpSet · exclusive intersections", "exactly", "linked identities"]
    ], "exactly"),
  problem("flows", "Where did the amount go?", "Four positive route counts from 1 to 3, ordered AA, AB, BA, BB. A and B are roles on two sides.",
    "A chord arc reads outgoing mass. Direction needs a ribbon end or the directed relation inspector. A sum of both directions hides the balance.",
    cube(4, positive), paired, [
      ["Stacked bars · both margins", "out in"], ["Sankey · directed ribbons", "cells"],
      ["Chord · outgoing amounts only", "out"], ["Chord · directed relations", "cells"],
      ["Heatmap · ordered pairs", "cells"], ["Bar · crossings only", "gross"],
      ["Stacks + crossing note", "out in gross", "joint count"]
    ], "cells"),
  problem("hierarchy", "Which leaves form a branch?", "Four named leaves of weight 1 to 3. The first number chooses the sibling of A among B, C and D.",
    "The first branch contains A. Shares are exact proportions of unpadded area. A parent’s enclosing disk includes packing space.",
    product([0,1,2], positive, positive, positive, positive), {
      tree: ["Who shares a parent", partition], leaf: ["Leaf counts", weights],
      total: ["Grand total", x => total(weights(x))], shares: ["Leaf proportions", x => shares(weights(x))],
      branches: ["Two branch counts", parts], branchShares: ["Branch proportions", x => shares(parts(x))]
    }, [
      ["Stacked bar · leaf counts", "leaf"], ["Treemap · normalized leaves", "shares tree"],
      ["Tree · parent links", "tree"], ["Pie · slices", "shares"], ["Circle pack · normalized leaf areas", "tree shares"],
      ["Partition · hierarchy + counts", "tree leaf"], ["Treemap + grand total", "shares tree total", "reference value"],
      ["Bar + parent labels", "leaf tree", "linked identities"]
    ], "branches"),
  problem("window", "What did the stream remember?", "Four successive levels from 1 to 3. The last three arrivals are stored as signed changes.",
    "Use an exact opening value at the same window boundary. An arrow repeated at a different scale adds no baseline.",
    cube(4, positive), {
      levels: ["All four levels", levels], start: ["Opening level", x => x[0]], end: ["Latest level", x => x[3]],
      deltas: ["Adjacent changes", changes], net: ["Overall change", x => x[3]-x[0]],
      first: ["First direction", sign], peak: ["Highest level", x => Math.max(...x)]
    }, [
      ["Arrows · changes", "deltas"], ["Waterfall · carried opening", "deltas start"],
      ["Line · levels", "levels"], ["Big number · latest", "end"], ["Arrow · net change", "net"],
      ["Changes + opening note", "deltas start", "reference value"]
    ], "end"),
  problem("distribution", "Which observation was extreme?", "Four named readings in order, each 0, 1, 2 or 3. Two fixed bins split at 2.",
    "A swarm without labels shows a multiset. Time or item identity only survives when it is disclosed. All multiplicities count.",
    cube(4, [0,1,2,3]), {
      bins: ["Bin frequencies", bins], sorted: ["Exact distribution", sorted],
      max: ["Maximum", x => Math.max(...x)], first: ["First reading", x => x[0]],
      owners: ["IDs at the maximum", x => x.map(v => v === Math.max(...x))], raw: ["Ordered readings", identity]
    }, [
      ["Histogram · two bins", "bins"], ["Swarm · unlabelled dots", "sorted"],
      ["Line · ordered levels", "raw"], ["Swarm · accessible ID on each dot", "raw"],
      ["Histogram + linked samples", "bins raw", "linked identities"]
    ], "owners"),
  problem("geo", "Which place is closer?", "One named stop relative to a hub. East or west, 1 to 3 km away, with an independent 1 to 3 minute trip.",
    "A radial travel-time cartogram keeps bearing but replaces kilometres with minutes. Use a calibrated horizontal transect and a fixed center.",
    product([-1,1], positive, positive), {
      side: ["Bearing", x => x[0]], distance: ["Kilometres", x => x[1]], time: ["Minutes", x => x[2]],
      rate: ["Minutes per kilometre", x => ratio(x[2],x[1])]
    }, [
      ["Tile map · position", "side distance"], ["Distance cartogram · cost radius", "side time"],
      ["Bar · minutes", "time"], ["Proportional symbol · time at location", "side distance time"],
      ["Cartogram + distance label", "side time distance", "reference value"]
    ], "rate"),
  problem("network", "Is there another way through?", "Three possible unweighted directed edges AB, BC and AC. Every subset occurs.",
    "A reachability summary hides redundant links. Direct dependencies and transitive paths have different meanings, even in an acyclic network.",
    cube(3, bit), {
      edges: ["All direct edges", identity], linked: ["A reaches C", reach],
      direct: ["A directly links to C", x => x[2]], via: ["Route via B", x => Boolean(x[0] && x[1])],
      count: ["Number of links", total], closure: ["All reachable pairs", x => [x[0], x[1], reach(x)]]
    }, [
      ["Heatmap · reachable pairs", "closure"], ["Node-link · directed edges", "edges"],
      ["Bar · edge count", "count"], ["Heatmap · directed adjacency", "edges"],
      ["Closure + direct AC marker", "closure direct", "linked identities"]
    ], "direct"),
  problem("mechanism", "Which turn produced a landing?", "Two labelled beads, each taking two left or right turns. Each right turn adds one to the landing index.",
    "This is a deterministic two-step model given the turns. Seeing the landings cannot establish a random law or the path. The actual simulator also has a seed.",
    cube(4, bit), {
      bins: ["Landing histogram", ([a,b,c,d]) => [0,1,2].map(k => Number(a+b===k)+Number(c+d===k))],
      ends: ["Landing by bead", ([a,b,c,d]) => [a+b,c+d]],
      first: ["First turn by bead", x => [x[0],x[2]]], turns: ["All four turns", identity],
      rights: ["Total right turns", total]
    }, [
      ["Histogram · final bins", "bins"], ["Galton board · turn replay", "turns"],
      ["Dot plot · named landings", "ends"], ["Bar · first turns by bead", "first"],
      ["Landings + first-turn history", "ends first", "retained history"]
    ], "turns")
]

export function evaluate(study, from, to, priorities = {}) {
  return assessMetaphor({
    signals: study.signals, source: study.charts[from].columns, target: study.charts[to].columns,
    questions: Object.keys(study.labels).map(id => ({ id, ...priorities[id] }))
  })
}
