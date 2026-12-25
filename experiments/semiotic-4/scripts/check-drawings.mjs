import assert from "node:assert/strict"

async function verifyNetworkDrawing(renderNetwork, graph) {
  const arc = { shape: "outline", d: "M0 10 a10 10 0 0110 -10 v10z", x: 50, y: 25 }
  const route = { shape: "outline", d: "M20,70 Q50,10 80,70 M80,70 h4 v4", fill: "none", strokeWidth: 2 }
  const marks = [
    { id: "card", node: "a", mark: arc },
    { id: "port", node: "a", label: "Output", mark: { hitArea: arc } },
    { id: "wire", edge: "out", zIndex: -1, mark: { drawing: route, hitArea: { ...route, strokeWidth: 14 } } },
    { id: "band", members: ["out", "back"], value: 2, mark: { drawing: arc, hitArea: false } },
  ]
  const request = { data: graph.data, layout: () => ({ marks }) }
  const { scene, svg } = await renderNetwork(request)
  const [card, port, wire, band] = scene.table.rows
  assert.deepEqual(card.shape, { kind: "rect", x: 50, y: 25, width: 10, height: 10 })
  assert.equal(card.details.relationships.links.length, 3)
  assert.deepEqual(port.details, card.details)
  assert.equal(port.shape, null)
  assert.equal(scene.evidence.markCount, 3)
  assert.deepEqual(wire.shape, { kind: "rect", x: 19, y: 39, width: 66, height: 36 })
  assert.equal(wire.details.relationships.link.id, "out")
  assert.equal(band.details, undefined)
  assert.deepEqual(band.cells, ["band", 2])
  assert.ok(svg.indexOf('data-source-id="wire"') < svg.indexOf('data-source-id="card"'))
  assert.match(svg, /transform="translate\(50 25\)"/)
  assert.doesNotMatch(svg, /stroke-width="14"/)
  const change = (mark, extra) => renderNetwork({ ...request, layout: () => ({ marks: [{ ...marks[0], ...mark }] }), ...extra })
  for (const d of ["L1,2", "M0 0 Z", "M0 0L1,1,", "M0 0 A5 4 0 2 0 1 1", "M0 0 Q1 1", 'M0 0h4" onload="alert(1)']) {
    await assert.rejects(change({ mark: { ...arc, d } }), /outline/)
  }
  await change({ mark: { ...arc, d: "m10,11 8,3 c5 4 1 2 3 0s5 4 6 3q4 5 6 7t5 0z" } })
  await assert.rejects(change({ parent: "card" }), /Cyclic/)
  await assert.rejects(change({ parent: "missing" }), /Unknown mark parent/)
  await assert.rejects(change({ node: "unknown" }), /Unknown source/)
  await assert.rejects(change({ edge: "out" }), /node or edge/)
  await assert.rejects(change({ zIndex: NaN }), /zIndex/)
  await assert.rejects(change({}, { edgeMark: () => arc }), /owns edgeMark/)
  await assert.rejects(change({ mark: { hitArea: [], drawing: arc } }), /geometry/)
  await assert.rejects(renderNetwork({ ...request, layout: () => ({ marks: [...marks, marks[0]] }) }), /Duplicate/)
}

// Exercise the public functions under Node, with no DOM, Canvas or Path2D.
export async function verifyDrawings({ renderNetwork, renderPlot }, options) {
  const graph = {
    layout: "positioned",
    data: {
      nodes: [{ id: "a", x: 70, y: 80 }, { id: "b", x: 260, y: 80 }],
      edges: [
        { id: "self", source: "a", target: "a" },
        { id: "out", source: "a", target: "b" },
        { id: "back", source: "b", target: "a" }
      ]
    }
  }
  const routes = []
  const chart = await renderNetwork({
    ...graph, title: "<Orders>", description: "Stock & returns",
    nodeMark(d, { base, incident }) {
      assert.deepEqual(incident.map(e => e.id), d.id === "a" ? ["self", "out", "back"] : ["out", "back"])
      return [base, { shape: "text", x: base.x, y: base.y, text: "</text><script>" }]
    },
    edgeMark(_, { base }) {
      routes.push(base)
      return base
    }
  }, { format: { value: n => n + " units" } })
  assert.match(chart.svg, /&lt;Orders&gt;/)
  assert.match(chart.svg, /Stock &amp; returns/)
  assert.doesNotMatch(chart.svg, /<script>/)
  assert.match(chart.svg, /a · 3 links/)
  assert.match(chart.svg, /a → b · 1 units/)
  assert.deepEqual(routes.map(r => r.curve), ["cubic", "quadratic", "quadratic"])
  assert.notDeepEqual(routes[1].points[1], routes[2].points[1])
  assert.deepEqual(chart.snapshot.data, graph.data)
  await verifyNetworkDrawing(renderNetwork, graph)
  const offscreen = await renderNetwork({ layout: "positioned", data: { nodes: [{ id: "outside", x: -180, y: 40 }] } })
  assert.equal(offscreen.scene.table.rows[0].shape, null)
  assert.equal(offscreen.scene.evidence.markCount, 0)
  const stroked = { layout: "positioned", data: { nodes: [{ id: "rim", x: -5, y: 40 }] }, radius: 4 }
  const outline = { stroke: "#ab12ef", strokeWidth: 20 }
  const visible = await renderNetwork({ ...stroked, styleRules: [{ when: true, style: outline }] }, options)
  assert.deepEqual(visible.scene.table.rows[0].shape, { kind: "rect", x: 0, y: 26, width: 9, height: 28 })
  const clear = await renderNetwork({ ...stroked, styleRules: [{ when: true, style: { ...outline, opacity: 0 } }] }, options)
  assert.equal(clear.scene.evidence.markCount, 0)
  for (const color of ["#abc0", "#11223300"]) {
    const invisible = await renderNetwork({ ...graph, nodeMark: (_, { base }) => ({ ...base, fill: color }) })
    assert.equal(invisible.scene.evidence.markCount, graph.data.edges.length)
  }
  const arc = await renderNetwork({ ...graph, layout: "arc", data: { ...graph.data, edges: graph.data.edges.slice(1, 2) } }, options)
  assert.match(arc.svg, /Q[\d.]+,-?[\d.]+ /)
  const reject = (change, error) => assert.rejects(renderNetwork({ ...graph, ...change }), error)
  await reject({ data: { nodes: null } }, /nodes/)
  await reject({ nodes: graph.data.nodes }, /Unknown network.nodes/)
  await reject({ edges: graph.data.edges }, /Unknown network.edges/)
  await assert.rejects(renderNetwork(graph.data), /Unknown network.nodes/)
  await reject({ nodeMark: () => [] }, /visible geometry/)
  await reject({ edgeMark: () => ({ shape: "path", points: [[0, 0], [0, 0]] }) }, /Empty path/)
  await reject({ edgeMark: (_, { base }) => ({ ...base, stroke: "url(#style)" }) }, /color/)
  await reject({ nodeMark: (_, { base }) => ({ ...base, dash: [0] }) }, /size/)
  await reject({ nodeMark: (_, { base }) => ({ ...base, onclick: "event" }) }, /onclick/)
  await reject({ layout: () => [] }, /one .* per record/)
  await reject({ layout: () => [graph.data.nodes[0], graph.data.nodes[0]] }, /Duplicate position/)
  await reject({ layout: () => [graph.data.nodes[0], { id: "unknown", x: 0, y: 0 }] }, /Missing position/)
  await reject({ id: "constructor" }, /Missing own field/)
  await reject({ id: "code.name" }, /Missing own field/)
  const data = [{ "code.name": "a", value: 5, type: "in" }, { "code.name": "b", value: 6, type: "out" }]
  const request = { data, id: "code.name", x: "type", y: "value" }
  const changed = await renderPlot({
    ...request, radius: 6,
    layout: ({ rows }) => rows.map((row, i) => ({ ...row, x: 25 + i * 100 })).reverse(),
    background: ({ rows }) => [{ shape: "path", points: rows.map(r => [r.x, r.y]), stroke: "muted" }],
    foreground: ({ scales }) => ({ shape: "text", x: scales.x("in"), y: 18, text: "Arrivals" })
  }, options)
  assert.deepEqual(changed.snapshot.marks.map(m => [m.id, m.box.left, m.cells[2]]), [["a", 19, 5], ["b", 119, 6]])
  assert.deepEqual(changed.scene.table.rows.map(r => r.cells), [["in", 5], ["out", 6]])
  assert.match(changed.svg, /Arrivals/)
  const styled = await renderPlot({
    data: [{ id: "first", x: 1, y: 6 }, { id: "last", x: 5, y: 2 }],
    layout: ({ rows }) => rows.map(row => ({ ...row, x: 30, y: 40 })),
    styleRules: [
      { when: { axis: "x", gte: 4 }, style: { fill: "#ab12ef" } },
      { when: { axis: "y", gte: 4 }, style: { fill: "#ae12bf" } }
    ]
  }, options)
  assert.match(styled.svg, /data-source-id="first"><title>[^<]*<\/title><path[^>]*fill="#ae12bf"/)
  assert.match(styled.svg, /data-source-id="last"><title>[^<]*<\/title><path[^>]*fill="#ab12ef"/)
  const hidden = await renderPlot({ ...request, mark: (_, { base }) => [{ ...base, x: -25 }, { ...base, x: 720 }] }, options)
  assert.equal(hidden.scene.evidence.markCount, 0)
  assert.equal(hidden.scene.table.totalRows, 2)
  await assert.rejects(renderPlot({ ...request, radius: "type" }, options), /Invalid size/)
  await assert.rejects(renderPlot({ ...request, axes: { x: { extent: [0, 2] } } }, options), /band axis/)
  await assert.rejects(renderPlot({ ...request, layout: () => [] }, options), /per record/)
}
