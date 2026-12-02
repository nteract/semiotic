import React, { useState } from "react"
import FrameDiagram from "./FrameDiagram.jsx"
import scenes from "../../../experiments/semiotic-4/target/docs-assets/frame-transfers.json"
import "./transfers.css"

const endpoints = scenes.sankey.nodes
const sankey = {
  ...scenes.sankey,
  nodes: endpoints.map((node) => ({
    ...node,
    labelX: node.x,
    // Keep this example's labels in the margins around its upper return lane.
    labelY: node.id === "south" ? scenes.sankey.height - 14 : 27,
    labelAnchor: "middle",
  })),
}
const colors = ["#73468c", "#1c736a", "#a04d29", "#405d9c"]
const colorById = new Map(endpoints.map((node, i) => [node.id, colors[i % colors.length]]))

const colorNode = (node) => colorById.get(node.id)

export default function TransferExample() {
  const [selected, choose] = useState(endpoints[0].id)
  const node = endpoints.find((n) => n.id === selected)
  return (
    <section className="hb-shipment" aria-label="Shipment comparison">
      <p>
        Both diagrams show crates sent among four locations. Hover, focus or tap a location in
        either chart to read its totals. Inspect a link to read its shipment.
      </p>
      <div className="hb-figure-grid">
        <FrameDiagram
          colorNode={colorNode}
          title="Circular Sankey"
          kind="circular"
          scene={sankey}
          selected={selected}
          choose={choose}
        />
        <FrameDiagram
          colorNode={colorNode}
          title="Chord diagram"
          kind="chord"
          scene={scenes.chord}
          selected={selected}
          choose={choose}
        />
      </div>
      <div className="hb-shipment-totals">
        <label>
          Location{" "}
          <select value={selected} onChange={(e) => choose(e.target.value)}>
            {endpoints.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </label>
        <output aria-label="Location totals">
          {node.label} received <strong>{node.incoming}</strong> crates and sent{" "}
          <strong>{node.outgoing}</strong>.
        </output>
      </div>
    </section>
  )
}
