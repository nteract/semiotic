import React, { useState } from "react"
import example from "../../../experiments/semiotic-4/target/docs-assets/frame-flow-ports.json"
import FrameDiagram from "./FrameDiagram.jsx"

const colors = {
  dispatch: "#40475c",
  north: "#176762",
  east: "#995127",
  west: "#754990",
  south: "#3f6095",
}
const colorNode = (node) => colors[node.id]
const colorEdge = (link) => colors[link.target]

function placeLabels(scene) {
  return {
    ...scene,
    nodes: scene.nodes.map((node) =>
      node.id === "dispatch"
        ? { ...node, labelX: node.x, labelY: node.y - node.height / 2 - 8, labelAnchor: "middle" }
        : node,
    ),
  }
}
const inputOrder = placeLabels(example.inputOrder)
const optimized = placeLabels(example.optimized)
const dispatch = optimized.nodes.find((node) => node.id === "dispatch")
const detail = { x: dispatch.x - 62, y: dispatch.y - 50, width: 180, height: 120 }

export default function PortExample() {
  const [magnified, setMagnified] = useState(false)
  const viewBox = magnified ? detail : undefined
  return (
    <section
      className="hb-flow-ports"
      data-magnified={magnified}
      aria-label="Sankey ribbon order comparison"
    >
      <p>
        Dispatch sends four shipments to four depots. The input lists the destinations from bottom
        to top. The Flows frame can attach the ribbons in destination order while keeping each depot
        in place and each shipment at its original width. Color follows the receiving depot. Hover,
        focus or tap a ribbon to read its shipment.
      </p>
      <label className="hb-port-magnifier">
        <input
          type="checkbox"
          checked={magnified}
          onChange={(event) => setMagnified(event.target.checked)}
        />
        Magnify the ribbons at Dispatch
      </label>
      <div className="hb-figure-grid">
        <FrameDiagram
          kind="sankey"
          scene={inputOrder}
          viewBox={viewBox}
          title="Input ribbon order"
          measurement={example.inputCrossings + " crossings"}
          colorNode={colorNode}
          colorEdge={colorEdge}
        />
        <FrameDiagram
          kind="sankey"
          scene={optimized}
          viewBox={viewBox}
          title="Destination order"
          measurement={example.crossings + " crossings"}
          colorNode={colorNode}
          colorEdge={colorEdge}
        />
      </div>
      <p>
        This fan reaches the minimum of zero crossings between the ribbon centerlines. Circular
        Sankey uses the same rule for forward ribbons that share a column span.
      </p>
    </section>
  )
}
