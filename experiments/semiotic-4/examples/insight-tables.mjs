// One small table for each kind of pattern, next to tables that look similar
// and lack it. Each entry names the finding that separates the two.
const table = (columns, rows) => rows.map((cells, i) =>
  Object.fromEntries([["id", "r" + (i + 1)], ...columns.map((name, j) => [name, cells[j]])]))
const bind = columns => ({ id: "id", ...Object.fromEntries(columns.map(name => [name, name])) })
const study = (kind, columns, finding, rows, lookalikes) => ({
  kind, finding, fields: bind(columns), rows: table(columns, rows),
  lookalikes: Object.fromEntries(Object.entries(lookalikes).map(([name, rows]) => [name, table(columns, rows)]))
})
const series = values => values.map((value, i) => [i + 1, value])
const lines = named => Object.entries(named).flatMap(([name, values]) => values.map((value, i) => [name, i + 1, value]))
/** Square regions in rows, each bordering the ones beside, above and below it. */
export const grid = rates => rates.flatMap((row, i) => row.map((rate, j) => [i + "," + j, rate * 10, 1000,
  [[i - 1, j], [i, j - 1], [i, j + 1], [i + 1, j]].filter(([a, b]) => rates[a]?.[b] !== undefined).map(place => place.join())]))
const samples = groups => Object.entries(groups).flatMap(([name, values]) => values.map(value => [name, value]))

export const studies = [
  study("trend", ["time", "value"], "step", series([20, 21, 20, 22, 41, 40, 42, 41]), {
    "steady climb": series([20, 23, 26, 29, 32, 35, 38, 41]),
    "one stray reading": series([20, 21, 20, 22, 41, 21, 20, 22]),
    "latest reading only": series([20, 21, 20, 22, 21, 20, 22, 41]),
    "flat": series([20, 20, 20, 20, 20, 20])
  }),
  study("trend", ["time", "value"], "turn", series([10, 18, 30, 31, 19, 9]), {
    "one stray reading": series([10, 11, 40, 11, 10, 9]),
    "steady climb": series([10, 14, 18, 22, 26, 30]),
    "climb with a dip": series([10, 16, 24, 25, 21, 34]),
    "climb that levels off": series([10, 18, 25, 30, 30, 30])
  }),
  study("trend", ["time", "value"], "spike", series([10, 11, 48, 12, 11, 10]), {
    "steady climb": series([10, 18, 26, 34, 42, 48]),
    "held for two readings": series([10, 11, 48, 47, 11, 10])
  }),
  study("trend", ["time", "value"], "repeats", series([20, 34, 12, 22, 35, 11, 21, 33, 13]), {
    "steady climb": series([12, 15, 18, 21, 24, 27, 30, 33, 36]),
    "only two cycles": series([20, 34, 12, 22, 35, 11, 21, 33]),
    "a beat that slips": series([20, 34, 12, 22, 11, 35, 33, 21, 13]),
    "one cycle upside down": series([20, 34, 12, 22, 11, 35, 21, 33, 13])
  }),
  study("series", ["series", "time", "value"], "trade-places", lines({ North: [50, 48, 45, 40, 36, 33], South: [20, 26, 30, 44, 50, 55] }), {
    "gap closes": lines({ North: [50, 48, 45, 44, 43, 42], South: [20, 26, 30, 34, 38, 41] }),
    "draws level": lines({ North: [50, 48, 45, 44, 44, 44], South: [20, 26, 30, 44, 44, 44] }),
    "crosses back": lines({ North: [50, 48, 45, 40, 36, 33], South: [20, 26, 30, 44, 50, 31] })
  }),
  study("series", ["series", "time", "value"], "gap-changes", lines({ North: [20, 22, 25, 30, 37, 45], South: [18, 19, 20, 21, 20, 22] }), {
    "rise together": lines({ North: [20, 22, 25, 30, 37, 45], South: [18, 20, 23, 28, 35, 43] }),
    "one wide reading": lines({ North: [20, 22, 25, 23, 45, 24], South: [18, 19, 20, 21, 20, 22] }),
    "a little wider": lines({ North: [30, 32, 34, 37, 39, 41], South: [18, 19, 20, 21, 22, 23] })
  }),
  study("series", ["series", "time", "value"], "against-the-rest",
    lines({ North: [20, 23, 25, 29, 32, 36], South: [40, 37, 36, 31, 28, 22], West: [10, 13, 12, 16, 19, 24] }), {
      "all rise": lines({ North: [20, 23, 25, 29, 32, 36], South: [40, 41, 42, 44, 46, 49], West: [10, 13, 12, 16, 19, 24] }),
      "only the last reading falls": lines({ North: [20, 23, 25, 29, 32, 36], South: [40, 41, 42, 44, 46, 22], West: [10, 13, 12, 16, 19, 24] }),
      "two against two": lines({ North: [20, 23, 25, 29, 32, 36], South: [40, 37, 36, 31, 28, 22], West: [10, 13, 12, 16, 19, 24], East: [30, 28, 27, 20, 15, 11] })
    }),
  study("series", ["series", "time", "value"], "step-together", lines({ North: [20, 21, 20, 40, 41, 42], South: [70, 72, 71, 52, 50, 51] }), {
    "a day apart": lines({ North: [20, 21, 20, 40, 41, 42, 41], South: [70, 72, 71, 72, 50, 51, 52] }),
    "only one steps": lines({ North: [20, 21, 20, 40, 41, 42], South: [70, 66, 62, 58, 54, 50] })
  }),
  study("distribution", ["group", "value"], "clusters", samples({ Harbor: [2, 3, 4, 18, 19, 20], Hill: [8, 10, 11, 12, 13, 15] }), {
    "evenly spread": samples({ Harbor: [2, 6, 10, 12, 16, 20], Hill: [8, 10, 11, 12, 13, 15] }),
    "two stray readings": samples({ Harbor: [2, 3, 4, 5, 19, 20], Hill: [8, 10, 11, 12, 13, 15] })
  }),
  study("distribution", ["group", "value"], "average-misleads", samples({ Harbor: [10, 11, 12, 13, 90], Hill: [18, 19, 20, 21, 22] }), {
    "same order": samples({ Harbor: [10, 11, 12, 13, 14], Hill: [18, 19, 20, 21, 22] }),
    "equal averages": samples({ Harbor: [10, 11, 12, 13, 54], Hill: [18, 19, 20, 21, 22] })
  }),
  study("comparison", ["item", "before", "after"], "growth-misleads", [["Atlas", 200, 260], ["Birch", 20, 40], ["Cedar", 90, 95]], {
    "same winner": [["Atlas", 200, 260], ["Birch", 20, 22], ["Cedar", 90, 95]],
    "growth from nothing": [["Atlas", 200, 260], ["Birch", 20, 40], ["Cedar", 0, 5]],
    "shared first place": [["Atlas", 200, 260], ["Birch", 20, 40], ["Cedar", 90, 150]]
  }),
  study("comparison", ["item", "before", "after"], "overtake", [["Atlas", 90, 70], ["Birch", 60, 95], ["Cedar", 20, 20]], {
    "gap closes": [["Atlas", 90, 90], ["Birch", 60, 85], ["Cedar", 20, 20]],
    "draws level": [["Atlas", 90, 90], ["Birch", 60, 90], ["Cedar", 20, 20]]
  }),
  study("comparison", ["item", "before", "after"], "total-misleads", [["Atlas", 100, 180], ["Birch", 50, 45], ["Cedar", 50, 40], ["Dune", 50, 44]], {
    "half fell": [["Atlas", 100, 180], ["Birch", 50, 45], ["Cedar", 50, 40], ["Dune", 50, 54]],
    "total also fell": [["Atlas", 100, 110], ["Birch", 50, 45], ["Cedar", 50, 40], ["Dune", 50, 44]]
  }),
  // Nodes use their own IDs, so these rows are written out.
  { kind: "hierarchy", finding: "largest-leaf-elsewhere", fields: { id: "id", parent: "parent", value: "value" },
    rows: tree({ North: [30, 28, 27], South: [45, 5, 5] }),
    lookalikes: { "same branch": tree({ North: [50, 28, 27], South: [45, 5, 5] }),
      "tied branches": tree({ North: [30, 28, 27], South: [45, 20, 20] }) } },
  { kind: "hierarchy", finding: "one-leaf-carries", fields: { id: "id", parent: "parent", value: "value" },
    rows: tree({ North: [80, 5, 5], South: [20, 20, 20] }),
    lookalikes: { "exactly half": tree({ North: [80, 40, 40], South: [20, 20, 20] }),
      "only two leaves": tree({ North: [80, 5], South: [20, 20, 20] }) } },
  study("network", ["source", "target", "value"], "only-connector",
    [["A", "B", 5], ["B", "C", 5], ["C", "A", 5], ["C", "D", 2], ["D", "E", 5], ["E", "F", 5], ["F", "D", 5]], {
      "second route": [["A", "B", 5], ["B", "C", 5], ["C", "A", 5], ["C", "D", 2], ["D", "E", 5], ["E", "F", 5], ["F", "D", 5], ["A", "E", 1]],
      "already separate": [["A", "B", 5], ["B", "C", 5], ["C", "A", 5], ["D", "E", 5], ["E", "F", 5], ["F", "D", 5]]
    }),
  study("network", ["source", "target", "value"], "busiest-not-best-connected",
    [["A", "B", 90], ["C", "A", 40], ["C", "D", 3], ["C", "E", 4], ["C", "F", 2]], {
      "same node": [["A", "B", 9], ["C", "A", 40], ["C", "D", 30], ["C", "E", 4], ["C", "F", 2]],
      "repeated links": [["A", "B", 30], ["A", "B", 30], ["B", "A", 30], ["C", "A", 40], ["C", "B", 3]]
    }),
  study("map", ["region", "count", "base", "area"], "count-misleads",
    [["Capital", 400, 1000, 10], ["Coast", 120, 200, 40], ["Plains", 50, 100, 90]], {
      "same leader": [["Capital", 700, 1000, 10], ["Coast", 120, 200, 40], ["Plains", 50, 100, 90]],
      "equal rates": [["Capital", 600, 1000, 10], ["Coast", 120, 200, 40], ["Plains", 60, 100, 90]]
    }),
  study("map", ["region", "count", "base", "area"], "area-misleads",
    [["Capital", 400, 1000, 10], ["Coast", 120, 200, 40], ["Plains", 60, 100, 90]], {
      "area follows people": [["Capital", 400, 1000, 200], ["Coast", 120, 200, 40], ["Plains", 60, 100, 90]],
      "exactly half": [["Capital", 400, 1000, 130], ["Coast", 120, 200, 40], ["Plains", 60, 100, 90]]
    }),
  study("map", ["region", "count", "base", "neighbors"], "one-block", grid([[30, 31, 12], [29, 11, 10], [9, 8, 13]]), {
    "same rates, scattered": grid([[30, 12, 31], [11, 10, 13], [29, 9, 8]]),
    "no clear break": grid([[31, 28, 22], [25, 19, 16], [13, 10, 7]]),
    "only a pair": grid([[30, 31, 12], [14, 11, 10], [9, 8, 13]])
  }),
  study("map", ["region", "count", "base", "neighbors"], "unlike-neighbors", grid([[18, 20, 21, 27], [20, 46, 22, 34], [21, 22, 36, 50], [28, 34, 50, 64]]), {
    "highest of all": grid([[18, 20, 21, 20], [20, 46, 22, 23], [21, 22, 26, 25], [23, 24, 25, 26]]),
    "a slope": grid([[18, 24, 30, 36], [24, 30, 36, 44], [30, 36, 44, 52], [36, 44, 52, 64]]),
    "a patchwork": grid([[18, 50, 20, 60], [52, 19, 48, 21], [22, 49, 23, 51], [53, 24, 50, 64]])
  }),
  study("map", ["region", "count", "base", "neighbors"], "sharpest-border", grid([[10, 12, 14], [11, 13, 40], [12, 15, 38]]), {
    "shared first place": grid([[10, 12, 14], [11, 14, 40], [12, 15, 38]]),
    "equal rates": grid([[10, 10, 10], [10, 10, 10], [10, 10, 10]])
  }),
  study("relationship", ["x", "y", "group"], "groups-reverse",
    [[1, 6, "S"], [2, 5, "S"], [3, 4, "S"], [6, 11, "L"], [7, 10, "L"], [8, 9, "L"]], {
      "one group agrees": [[1, 6, "S"], [2, 5, "S"], [3, 4, "S"], [6, 9, "L"], [7, 10, "L"], [8, 11, "L"]],
      "two records each": [[1, 6, "S"], [3, 4, "S"], [6, 11, "L"], [8, 9, "L"]],
      "one group": [[1, 6, "S"], [2, 5, "S"], [3, 4, "S"]]
    }),
  study("relationship", ["x", "y", "group"], "one-record-decides",
    [[1, 5, "A"], [2, 4, "A"], [3, 3, "A"], [4, 2, "A"], [20, 20, "A"]], {
      "in line with the rest": [[1, 1, "A"], [2, 2, "A"], [3, 3, "A"], [4, 4, "A"], [20, 20, "A"]],
      "unrelated without it": [[1, 1, "A"], [1, 2, "A"], [2, 1, "A"], [2, 2, "A"], [20, 20, "A"]]
    })
]

function tree(branches) {
  return [{ id: "All", parent: null, value: null }, ...Object.entries(branches).flatMap(([name, values]) => [
    { id: name, parent: "All", value: null },
    ...values.map((value, i) => ({ id: name + " " + (i + 1), parent: name, value }))
  ])]
}
