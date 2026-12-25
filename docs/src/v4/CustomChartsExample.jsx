import React, { useEffect, useRef, useState } from "react"
import { mountNetwork, mountPlot } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { linkCharts } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { RendererReference, useDiagramRenderer } from "./RendererReference.jsx"
import "./custom-charts.css"

const branches = [
  { name: "Oak", side: "Sending" }, { name: "Lake", side: "Sending" },
  { name: "Union", side: "Receiving" }, { name: "Hill", side: "Receiving" },
]
const transfers = [
  { id: "OU", from: "Oak", to: "Union", books: 34 },
  { id: "OH", from: "Oak", to: "Hill", books: 12 },
  { id: "LU", from: "Lake", to: "Union", books: 18 },
  { id: "LH", from: "Lake", to: "Hill", books: 26 },
]

function columns({ nodes, plot }) {
  return nodes.map(({ id, index, datum }) => ({
    id, x: datum.side === "Sending" ? 68 : plot.width - 68, y: index % 2 ? 181 : 63,
  }))
}

function card(_, { x, y, label, incident }) {
  const count = incident.reduce((total, e) => total + e.value, 0)
  return [
    { shape: "rect", x: x - 52, y: y - 31, width: 104, height: 62, fill: "surface", stroke: "series", strokeWidth: 2 },
    { shape: "rect", x: x - 52, y: y - 31, width: 6, height: 62 },
    { shape: "text", x, y: y - 9, text: label, fontSize: 17 },
    { shape: "text", x, y: y + 13, text: count + " books", fontSize: 14, fill: "muted" },
  ]
}

function ribbon(_, { source, target, base }) {
  const mid = (source.x + target.x) / 2
  return { ...base, curve: "cubic", opacity: .76, points: [
    [source.x, source.y], [mid, source.y], [mid, target.y], [target.x, target.y],
  ] }
}

// Keep the branch as a single reading, and read each shipment twice, at
// its output socket and along its route. Both inherit the shipment's ID.
function ports({ nodes, edges, plot }) {
  const positions = new Map(columns({ nodes, plot }).map(p => [p.id, p]))
  const marks = nodes.map(({ id, label }) => ({
    id: "node:" + id, node: id,
    mark: card(null, { ...positions.get(id), label, incident: edges.filter(e => e.source === id || e.target === id) }),
  }))
  for (const { id, source, target, value } of edges) {
    const from = positions.get(source), to = positions.get(target)
    const x = from.x + 56, y = from.y + (to.y < plot.height / 2 ? -14 : 14)
    const mid = (from.x + to.x) / 2, end = to.x - 52, row = to.y + (from.y < plot.height / 2 ? -14 : 14)
    const path = { shape: "outline", d: `M${x},${y} C${mid},${y} ${mid},${row} ${end},${row}`, stroke: "series" }
    marks.push({ id: "port:" + id, parent: "node:" + source, edge: id, label: source + " dispatch to " + target,
      mark: { shape: "point", x, y, radius: 8, stroke: "surface", strokeWidth: 2 } })
    marks.push({ id: "link:" + id, edge: id, zIndex: -1, mark: {
      drawing: { ...path, strokeWidth: value / 2, opacity: .76 },
      hitArea: { ...path, strokeWidth: Math.max(16, value / 2) },
    } })
  }
  return { marks }
}

function transferMark(_, { x, y, scales, base }) {
  const left = scales.x(0)
  return [
    { shape: "path", points: [[left, y], [x, y]], stroke: "series", strokeWidth: 4 },
    { ...base, radius: 7 },
  ]
}

const tilted = type => type === "flat" ? type : { type, grid: true }

const plot = { width: 480, height: 244 }
const theme = { version: 1, colors: { categorical: ["#156765", "#a44b1c"], surface: "#fffef9", text: "#183333" } }

export default function CustomChartsExample() {
  const renderer = useDiagramRenderer()
  const [layout, setLayout] = useState("columns")
  const [view, setView] = useState("flat")
  const [failure, setFailure] = useState("")
  const [message, setMessage] = useState("")
  const graph = useRef(null)
  const amounts = useRef(null)
  const owner = useRef(null)
  const saved = useRef(null)
  const latest = useRef(view)

  function turn(event) {
    latest.current = event.target.value
    setView(latest.current)
    owner.current?.setPerspective(tilted(latest.current))
  }

  useEffect(() => {
    let active = true
    const release = []
    const controls = layout === "ports" ? { layout: ports } : layout === "columns" ? { layout: columns, nodeMark: card, edgeMark: ribbon } : {
      layout, radius: 10,
      nodeMark: (_, { base, x, y, label }) => [base, { shape: "text", text: label, x, y: y < 45 && latest.current === "flat" ? y + 23 : y - 22 }],
    }
    setFailure("")
    async function draw() {
      const network = await mountNetwork(graph.current, {
        title: "Branch transfers", plot, theme, data: { nodes: branches, edges: transfers },
        id: "name", source: "from", target: "to", value: "books", colorBy: "side",
        ...(layout !== "ports" && { edgeWidth: edge => edge.books / 2 }), zoomable: true, draggable: layout !== "ports", legend: { interaction: "highlight" }, ...controls,
      }, { renderer })
      if (!active) return network.dispose()
      owner.current = network
      // The reader may have chosen another view while this one was opening.
      network.setPerspective(tilted(latest.current))
      release.push(() => network.dispose())
      const totals = await mountPlot(amounts.current, {
        title: "Books per route", data: transfers, theme, plot: { width: 264, height: 172 },
        x: "books", y: d => d.from + " → " + d.to, mark: transferMark,
        axes: { x: { label: "Books", extent: [0, 40] } },
      }, { renderer })
      if (!active) return totals.dispose()
      release.push(() => totals.dispose())
      const links = await linkCharts("library", { branches: { chart: network }, routes: { chart: totals } }, {
        resume: saved.current ?? undefined,
        onChange: state => {
          if (!active) return
          const entries = transfers.filter(t => state.highlight?.members.includes(t.id))
          const count = entries.reduce((sum, t) => sum + t.books, 0)
          setMessage(entries.length ? count + " books on " + entries.length + (entries.length === 1 ? " route" : " routes") : "")
        },
      })
      if (!active) return links.dispose()
      release.push(() => {
        try {
          saved.current = links.checkpoint()
        } finally {
          links.dispose()
        }
      })
    }
    draw().catch(error => { if (active) setFailure(error.message) })
    return () => {
      active = false
      owner.current = null
      for (const dispose of release.reverse()) dispose()
    }
  }, [layout, renderer])

  return (
    <section className="custom-branches" aria-label="Library transfers">
      <header>
        <div>
          <span>Library exchange · Tuesday</span>
          <h2>Where did Oak’s books go?</h2>
        </div>
        <RendererReference />
      </header>
      <p>Choose Oak to see its two shipments. Follow a route into the second chart to compare it with the other three.</p>
      <div className="custom-controls">
        <label>Layout <select value={layout} onChange={event => setLayout(event.target.value)}>
          <option value="columns">Branch cards</option>
          <option value="ports">Dispatch ports</option>
          <option value="force">Force</option>
          <option value="arc">Arc</option>
          <option value="radial">Radial</option>
        </select></label>
        <label>View <select value={view} onChange={turn}>
          <option value="flat">Flat</option>
          <option value="isometric">Isometric</option>
          <option value="dimetric">Low angle</option>
          <option value="cabinet">Front</option>
        </select></label>
        <button onClick={() => owner.current?.fit()}>Reset zoom</button>
        {layout !== "ports" && <button onClick={() => owner.current?.unpin()}>Reset branches</button>}
        <output>{message || "90 books on 4 routes"}</output>
      </div>
      {failure && <p role="alert">{failure}</p>}
      <div className="custom-views">
        <div ref={graph} />
        <div ref={amounts} />
      </div>
      <footer>{layout === "ports" && "Press Enter on a sending branch to inspect its ports. Escape returns to the branch. "}Line width shows books sent. Choose a legend item to lock a group. {layout !== "ports" && "Drag a branch to move it, or press M on it and use the arrow keys. "}Press L and N to follow a branch’s shipments. Drag the background to pan, use + or − to zoom, and press 0 to fit.</footer>
    </section>
  )
}
