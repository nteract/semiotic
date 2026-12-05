// Independent witnesses for the first public geometry contract. All fixtures are
// authored in chart units. Expected geometry is derived below, outside the solver.
import assert from "node:assert/strict"
export const plot = { width: 240, height: 160 }
const by = (s, role) => s.marks.filter((m) => m.role === role)
const one = (s, role, ...key) => {
  const selected = by(s, role).filter(
    (m) => !key.length || JSON.stringify(m.key) === JSON.stringify(key)
  )
  assert.equal(selected.length, 1, role + " " + key.join("/"))
  return selected[0]
}
const near = (a, b) =>
  assert.ok(Math.abs(a - b) < 1e-6, a + " differs from " + b)
const bag = (sample) => [
  { id: "A", value: 1 },
  { id: "B", value: 3 },
  ...(sample ? [{ id: "C", value: 2 }] : [])
]
const series = (extra) => ({
  series: ["A", "B"],
  rows: [
    { id: "morning", values: [1, 3] },
    { id: "evening", values: [3, 1] },
    ...(extra ? [{ id: "night", values: [2, 2] }] : [])
  ]
})
const groups = (extra) => ({
  groups: [
    {
      id: "A",
      samples: (extra ? [1, 2, 2, 3, 9] : [1, 2, 2, 3]).map((value, i) => ({
        id: String(i),
        value
      }))
    }
  ]
})
const graph = (extra) => ({
  nodes: ["A", "B", "C", ...(extra ? ["D"] : [])],
  edges: [
    { id: "ab", source: "A", target: "B", weight: 4 },
    { id: "bc", source: "B", target: "C", weight: 2 },
    { id: "ca", source: "C", target: "A", weight: 1 },
    ...(extra ? [{ id: "cd", source: "C", target: "D", weight: 3 }] : [])
  ]
})
const symbols = (e) => [
  { id: "east", position: [20, 0], value: 4 },
  { id: "north", position: [0, 20], value: 1 },
  ...(e ? [{ id: "west", position: [-30, 0], value: 2 }] : [])
]
export const corpus = [
  [
    "bump",
    series,
    (s) => {
      const a = one(s, "rank", "A").points
      near(a[0][1], 160)
      near(a[1][1], 0)
    }
  ],
  [
    "area",
    series,
    (s) => {
      const a = one(s, "area", "A")
      assert.ok(a.closed)
      near(a.points[0][1], (160 * 2) / 3)
      near(a.points.at(-1)[1], 160)
    }
  ],
  [
    "difference",
    series,
    (s, e) => {
      const a = one(s, "difference", "morning", "A"),
        b = one(s, "difference", "morning", "B")
      const cx = e ? 60 : 120
      assert.ok(
        [a, b].every((m) =>
          m.points.some(
            ([x, y]) => Math.abs(x - cx) < 1e-6 && Math.abs(y - 80) < 1e-6
          )
        )
      )
    }
  ],
  [
    "stacked-area",
    (e) => ({ ...series(e), normalize: true }),
    (s) => {
      const a = one(s, "area", "A"),
        b = one(s, "area", "B")
      near(a.points[0][1], 120)
      near(b.points[0][1], 0)
      near(b.points.at(-1)[1], 120)
    }
  ],
  [
    "multi-axis-line",
    (e) => {
      const m = series(e)
      m.rows.forEach((r) => {
        r.values[1] *= 100
      })
      return m
    },
    (s) => {
      near(one(s, "series", "A").points[0][1], 160)
      near(one(s, "series", "B").points[0][1], 0)
      assert.deepEqual(s.scales.find((a) => a.id === "series:B").domain, [100, 300])
    }
  ],
  [
    "radar",
    (e) => ({
      series: ["A", "B", "C"],
      rows: [
        { id: "first", values: [4, 4, 4] },
        ...(e ? [{ id: "half", values: [2, 2, 2] }] : [])
      ]
    }),
    (s, e) => {
      assert.equal(by(s, "axis").length, 3)
      const pts = one(s, "series", "first").points
      for (const [x, y] of pts) near(Math.hypot(x - 120, y - 80), 80)
      if (e)
        for (const [x, y] of one(s, "series", "half").points)
          near(Math.hypot(x - 120, y - 80), 40)
    }
  ],
  [
    "scatterplot-matrix",
    series,
    (s, e) => {
      assert.equal(by(s, "observation").length, 2 * (e ? 3 : 2))
      const a = one(s, "observation", "B", "A", "morning")
      near(a.x, 238)
      near(a.y, 78)
      assert.ok(by(s, "distribution").length >= 4)
    }
  ],
  [
    "bubble",
    (e) => ({
      rows: symbols(e).map((r) => ({
        id: r.id,
        x: r.position[0],
        y: r.position[1],
        size: r.value
      }))
    }),
    (s) =>
      near(
        one(s, "observation", "east").radius ** 2 /
          one(s, "observation", "north").radius ** 2,
        4
      )
  ],
  [
    "quadrant",
    (e) => ({
      threshold: [0, 0],
      rows: [
        { id: "a", x: -1, y: -2 },
        { id: "b", x: 1, y: 2 },
        ...(e ? [{ id: "zero", x: 0, y: 0 }] : [])
      ]
    }),
    (s) => {
      const regions = by(s, "quadrant")
      assert.equal(regions.length, 4)
      for (const r of regions) {
        near(r.width, 120)
        near(r.height, 80)
      }
    }
  ],
  [
    "candlestick",
    (e) => [
      { id: "rise", x: 0, open: 2, low: 1, high: 5, close: 4 },
      ...(e ? [{ id: "fall", x: 1, open: 3, low: 1, high: 5, close: 2 }] : [])
    ],
    (s, e) => {
      const body = one(s, "rise", "rise")
      near(body.y, 40)
      near(body.height, 80)
      assert.deepEqual(
        one(s, "wick", "rise").points.map((p) => p[1]),
        [160, 0]
      )
      if (e) near(one(s, "fall", "fall").height, 40)
    }
  ],
  [
    "grouped-bar",
    series,
    (s) => {
      const a = one(s, "bar", "morning", "A"),
        b = one(s, "bar", "morning", "B")
      near(a.x + a.width, b.x)
      near(a.height * 3, b.height)
    }
  ],
  [
    "stacked-bar",
    series,
    (s) => {
      const a = one(s, "bar", "morning", "A"),
        b = one(s, "bar", "morning", "B")
      near(a.x, b.x)
      near(a.y, b.y + b.height)
      near(a.height + b.height, 160)
    }
  ],
  [
    "likert",
    (e) => ({
      series: ["against", "neutral", "for"],
      rows: [
        { id: "q", values: [2, 2, 2] },
        ...(e ? [{ id: "q2", values: [1, 0, 2] }] : [])
      ]
    }),
    (s) => {
      const n = one(s, "bar", "q", "neutral")
      near(n.x + n.width / 2, 120)
      near(n.width, 80)
    }
  ],
  [
    "swimlane",
    series,
    (s) => {
      const a = one(s, "bar", "morning", "A"),
        b = one(s, "bar", "morning", "B")
      near(a.y + a.height, b.y)
      near(a.x, b.x)
      near(3 * a.width, b.width)
    }
  ],
  [
    "dot",
    groups,
    (s, e) => {
      const points = by(s, "sample")
      assert.equal(points.length, e ? 5 : 4)
      assert.ok(points.every((m) => m.x === 120))
      near(points[1].y, points[2].y)
    }
  ],
  [
    "swarm",
    groups,
    (s, e) => {
      const pts = by(s, "sample")
      assert.equal(pts.length, e ? 5 : 4)
      for (const [i, a] of pts.entries())
        for (const b of pts.slice(i + 1))
          assert.ok(
            Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius - 1e-8
          )
    }
  ],
  [
    "box",
    groups,
    (s, e) => {
      const box = one(s, "quartiles")
      const median = one(s, "median").points[0][1]
      assert.ok(box.y <= median && median <= box.y + box.height)
      near(median, e ? 140 : 80)
      assert.equal(by(s, "outlier").length, e ? 1 : 0)
    }
  ],
  [
    "violin",
    groups,
    (s) => {
      const a = one(s, "density")
      assert.ok(a.closed)
      for (let i = 0; i < a.points.length / 2; i++) {
        near(a.points[i][0] + a.points.at(-1 - i)[0], 240)
        near(a.points[i][1], a.points.at(-1 - i)[1])
      }
    }
  ],
  ...["pie", "donut"].map((chart) => [
    chart,
    (e) => ({ rows: bag(e) }),
    (s) => {
      const a = one(s, "slice", "A"),
        b = one(s, "slice", "B")
      near(a.end, b.start)
      near((b.end - b.start) / (a.end - a.start), 3)
      near(a.inner, chart === "pie" ? 0 : 40)
      near(by(s, "slice").at(-1).end - a.start, 2 * Math.PI)
    }
  ]),
  [
    "gauge",
    (e) => ({ domain: [20, 80], rows: [{ id: "level", value: e ? 65 : 50 }] }),
    (s, e) => {
      const a = one(s, "reading")
      near(a.end - a.start, Math.PI * (e ? 0.75 : 0.5))
      near(one(s, "track").end, 2 * Math.PI)
    }
  ],
  [
    "funnel",
    (e) => ({ rows: bag(e) }),
    (s) => {
      const a = one(s, "stage", "A").points,
        b = one(s, "stage", "B").points
      assert.deepEqual(a[2], b[1])
      assert.deepEqual(a[3], b[0])
      near((b[1][0] - b[0][0]) / (a[1][0] - a[0][0]), 3)
    }
  ],
  [
    "choropleth",
    (e) => [
      {
        id: "seam",
        value: 3,
        rings: [
          [
            [179, 0],
            [-179, 0],
            [-179, 2],
            [179, 2],
            [179, 0]
          ]
        ]
      },
      ...(e
        ? [
            {
              id: "home",
              value: 2,
              rings: [
                [
                  [1, 0],
                  [2, 0],
                  [1, 2],
                  [1, 0]
                ]
              ]
            }
          ]
        : [])
    ],
    (s) => {
      const parts = by(s, "region").filter((m) => m.key[0] === "seam")
      assert.equal(parts.length, 2)
      for (const m of parts) {
        const xs = m.rings[0].map((p) => p[0])
        assert.ok(Math.max(...xs) - Math.min(...xs) < 1)
      }
      assert.equal(s.readings.find((r) => r.id === "seam").value, 3)
    }
  ],
  [
    "proportional-symbol-map",
    symbols,
    (s) =>
      near(
        one(s, "symbol", "east").radius ** 2 /
          one(s, "symbol", "north").radius ** 2,
        4
      )
  ],
  [
    "flow-map",
    (e) => [
      { id: "seam", from: [170, 0], to: [-170, 0] },
      ...(e ? [{ id: "local", from: [0, 0], to: [2, 4] }] : [])
    ],
    (s) => {
      const a = one(s, "route", "seam", "0"),
        b = one(s, "route", "seam", "1")
      near(a.points.at(-1)[0], 200)
      near(b.points[0][0], 40)
      near(a.points.at(-1)[1], 80)
    }
  ],
  [
    "distance-cartogram",
    (e) => ({ origin: [0, 0], rows: symbols(e) }),
    (s) => {
      const a = one(s, "place", "east"),
        b = one(s, "place", "north")
      near(a.x, 200)
      near(a.y, 80)
      near(b.x, 120)
      near(b.y, 60)
    }
  ],
  [
    "tile-map",
    (e) => ({ center: [e ? 179 : 0, 0], zoom: 1 }),
    (s) => {
      const ts = by(s, "tile")
      assert.equal(ts.length, 4)
      for (const t of ts) {
        near(t.width, 256)
        near(t.height, 256)
        assert.ok(["0", "1"].includes(t.key[1]))
      }
    }
  ],
  [
    "word-cloud",
    (e) =>
      bag(e).map((r) => ({
        id: r.id,
        text: r.id,
        width: 36,
        height: 16,
        fontSize: 16,
        weight: r.value
      })),
    (s) => {
      const ws = by(s, "word")
      near(
        one(s, "word", "A").size / one(s, "word", "B").size,
        Math.sqrt(1 / 3)
      )
      for (const [i, a] of ws.entries())
        for (const b of ws.slice(i + 1))
          assert.ok(
            Math.abs(a.center[0] - b.center[0]) >= (a.width + b.width) / 2 ||
              Math.abs(a.center[1] - b.center[1]) >= (a.height + b.height) / 2
          )
    }
  ],
  [
    "motif-braid",
    (e) => [
      { id: "one", states: ["A", "B"] },
      { id: "two", states: ["A", "C"] },
      ...(e ? [{ id: "three", states: ["A", "C", "D"] }] : [])
    ],
    (s, e) => {
      assert.equal(
        s.readings.find((r) => r.prefix.length === 1).count,
        e ? 3 : 2
      )
      assert.deepEqual(
        one(s, "trajectory", "one").points[0],
        one(s, "trajectory", "two").points[0]
      )
    }
  ],
  [
    "dependency-forest",
    graph,
    (s, e) => {
      assert.equal(by(s, "backbone").length, e ? 3 : 2)
      assert.equal(by(s, "residual").length, 1)
      assert.equal(by(s, "node").length, e ? 4 : 3)
    }
  ],
  [
    "resolution-atlas",
    (e) => ({ ...graph(e), thresholds: [4, 2, 1] }),
    (s) => {
      const final = s.readings.filter((r) => r.threshold === 1)
      assert.equal(final.length, 1)
      assert.equal(final[0].cycleRank, 1)
      assert.ok(by(s, "membership").length > 0)
    }
  ],
  [
    "boundary-loom",
    (e) => ({ ...graph(e), thresholds: [4, 2, 1] }),
    (s, e) => {
      assert.equal(by(s, "edge-column").length, e ? 4 : 3)
      for (const [t, expected] of [
        [4, false],
        [1, true]
      ])
        assert.equal(
          s.readings.find((r) => r.threshold === t && r.edge === "ca").internal,
          expected
        )
    }
  ]
]
