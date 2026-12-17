const assert = require("node:assert/strict")

module.exports = async function verifyBoundedRenderer(server) {
  const props = {
    chartId: "bounded-matrix",
    fields: ["a", "b", "c"],
    diagonal: "label",
    data: [
      { a: 1, b: 3, c: 4 },
      { a: 2, b: 4, c: 7 }
    ]
  }
  const options = { precision: 2 }
  const json = JSON.stringify({
    component: "ScatterplotMatrix",
    props,
    options
  })
  const expected = server.renderChartWithEvidence(
    "ScatterplotMatrix",
    props,
    options
  )
  const bytes = Buffer.byteLength(JSON.stringify(expected))
  const render = server.createBoundedRenderer({
    maxConcurrent: 1,
    maxInputBytes: Buffer.byteLength(json),
    maxMatrixWork: 18,
    maxMarks: 12,
    maxOutputBytes: bytes
  })
  const rejected = (promise, code) =>
    assert.rejects(
      promise,
      (error) =>
        error instanceof server.BoundedRenderError &&
        error.code === code &&
        !("svg" in error) &&
        !("evidence" in error)
    )

  const scene = await render(json)
  assert.deepEqual(scene, expected)
  assert.equal(scene.evidence.markCount, 12)
  assert.equal((scene.svg.match(/<circle\b/g) ?? []).length, 12)
  await rejected(render(json + " "), "INPUT_LIMIT")
  await rejected(
    server.createBoundedRenderer({ maxInputBytes: 5 })('"éé"'),
    "INPUT_LIMIT"
  )
  await rejected(render("{"), "INVALID_REQUEST")
  await rejected(render('{"component":"Unknown","props":{}}'), "RENDER_FAILED")
  await rejected(
    server.createBoundedRenderer({ maxMatrixWork: 17 })(json),
    "WORK_LIMIT"
  )
  // A short, wide table expands to tens of thousands of pairwise row visits.
  const wideFields = Array.from({ length: 24 }, (_, index) => `field${index}`)
  const wideRow = Object.fromEntries(
    wideFields.map((field, index) => [field, index])
  )
  const limited = server.createBoundedRenderer({ maxMatrixWork: 10_000 })
  await rejected(
    limited(
      JSON.stringify({
        component: "ScatterplotMatrix",
        props: { fields: wideFields, data: Array(60).fill(wideRow) }
      })
    ),
    "WORK_LIMIT"
  )
  // With three fields and two rows, ten diagonal bins add 30 to the 18 row visits.
  await rejected(
    server.createBoundedRenderer({ maxMatrixWork: 47 })(
      JSON.stringify({
        component: "ScatterplotMatrix",
        props: { ...props, diagonal: "histogram", histogramBins: 10 }
      })
    ),
    "WORK_LIMIT"
  )
  const network = {
    nodes: [{ id: "a" }, { id: "b" }],
    edges: [{ source: "a", target: "b" }],
    iterations: 2,
    chartId: "bounded-force"
  }
  const bounded = server.createBoundedRenderer({
    maxLayoutWork: 6,
    maxConcurrent: 1
  })
  // A partial list still expands to three nodes when the frame ingests edges.
  const partial = {
    ...network,
    nodes: [{ id: "a" }],
    edges: [...network.edges, { source: "a", target: "c" }]
  }
  for (const [component, props] of [
    ["ForceDirectedGraph", { ...network, iterations: 1e9 }],
    ["ForceDirectedGraph", { ...network, frameProps: { iterations: 3 } }],
    ["ForceDirectedGraph", { ...network, frameProps: { iterations: null } }],
    ["ForceDirectedGraph", partial],
    ["ChordDiagram", partial],
    [
      "ChordDiagram",
      {
        nodes: [{ id: "a" }],
        frameProps: {
          edges: [
            { from: "a", to: "b" },
            { from: "c", to: "b" }
          ],
          sourceAccessor: "from",
          targetAccessor: "to"
        }
      }
    ],
    [
      "ForceDirectedGraph",
      { ...partial, iterations: 1, frameProps: { chartType: "chord" } }
    ],
    [
      "ChordDiagram",
      { ...network, frameProps: { chartType: "force", iterations: 3 } }
    ],
    [
      "ChordDiagram",
      { ...network, frameProps: { chartType: null, iterations: 3 } }
    ],
    ["ChordDiagram", { ...network, nodes: [...network.nodes, { id: "c" }] }],
    ["Histogram", { data: [1, 2], bins: 4 }],
    ["Histogram", { data: [{ value: 1 }], bins: 0 }],
    [
      "BarChart",
      {
        data: [{ category: "a", value: 1 }],
        frameProps: { chartType: "histogram", bins: 7 }
      }
    ],
    ["ViolinPlot", { data: [1], bins: 1e8 }],
    ["RidgelinePlot", { data: [1], bins: 1e8 }]
  ]) {
    await rejected(bounded(JSON.stringify({ component, props })), "WORK_LIMIT")
  }
  assert.deepEqual(
    await bounded(
      JSON.stringify({ component: "ForceDirectedGraph", props: network })
    ),
    server.renderChartWithEvidence("ForceDirectedGraph", network)
  )
  const atLimit = { ...network, nodes: [{ key: "a" }], nodeIdAccessor: "key" }
  assert.deepEqual(
    await bounded(
      JSON.stringify({ component: "ForceDirectedGraph", props: atLimit })
    ),
    server.renderChartWithEvidence("ForceDirectedGraph", atLimit)
  )
  assert.throws(
    () => server.createBoundedRenderer({ maxLayoutWork: 0 }),
    RangeError
  )
  assert.deepEqual(await limited(json), expected)
  await rejected(
    server.createBoundedRenderer({ maxMarks: 11 })(json),
    "MARK_LIMIT"
  )
  await rejected(
    server.createBoundedRenderer({ maxOutputBytes: bytes - 1 })(json),
    "OUTPUT_LIMIT"
  )
  assert.throws(
    () => server.createBoundedRenderer({ timeoutMs: NaN }),
    RangeError
  )

  const signal = new AbortController()
  const pending = render(json, signal.signal)
  await rejected(render(json), "BUSY")
  setTimeout(() => signal.abort(), 5)
  await rejected(pending, "CANCELLED")
  await rejected(render(json, signal.signal), "CANCELLED")
  await rejected(
    server.createBoundedRenderer({ timeoutMs: 1 })(json),
    "DEADLINE"
  )

  // A slot is available immediately after rejection, including after worker failure.
  assert.deepEqual(await render(json), expected)
}
