import React, { useId, useLayoutEffect, useRef, useState } from "react"
import { buildDrawing } from "../../../experiments/semiotic-4/examples/network-author/drawing.js"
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

function ShipmentChart({ kind, scene, title, selected, choose }) {
  const plot = useRef(null)
  const drawing = useRef(null)
  const tooltip = useRef(null)
  const tipId = useId()
  useLayoutEffect(() => {
    const host = drawing.current
    const tip = tooltip.current
    const box = plot.current
    const { root } = buildDrawing(scene, { ...scene, kind }, undefined, title, (node) =>
      colorById.get(node.id),
    )
    host.replaceChildren(root)
    // Edge marks describe transfers. Selecting an endpoint is a node action.
    for (const edge of root.querySelectorAll('[data-type="edge"]')) {
      edge.setAttribute("role", "img")
      edge.removeAttribute("aria-pressed")
    }
    let active
    function hide() {
      active?.removeAttribute("aria-describedby")
      active = undefined
      tip.hidden = true
    }
    function show(event) {
      const mark = event.target.closest(".mark")
      if (!mark) return
      hide()
      active = mark
      if (mark.dataset.type === "node") choose(mark.dataset.id)
      mark.setAttribute("aria-describedby", tipId)
      tip.textContent = mark.dataset.info
      tip.hidden = false
      const bounds = box.getBoundingClientRect()
      const target = mark.getBoundingClientRect()
      const x = (event.clientX ?? target.left + target.width / 2) - bounds.left
      const y = (event.clientY ?? target.top + target.height / 2) - bounds.top
      tip.style.left = Math.max(3, Math.min(x + 9, box.clientWidth - tip.offsetWidth - 3)) + "px"
      tip.style.top = Math.max(3, Math.min(y + 9, box.clientHeight - tip.offsetHeight - 3)) + "px"
    }
    function leave(event) {
      if (!active?.contains(event.relatedTarget)) hide()
    }
    function key(event) {
      if (event.key === "Escape") hide()
      const mark = event.target.closest?.('[data-type="node"]')
      if (mark && root.contains(mark) && ["Enter", " "].includes(event.key)) {
        event.preventDefault()
        show(event)
      }
    }
    root.addEventListener("pointerover", show)
    root.addEventListener("click", show)
    root.addEventListener("focusin", show)
    root.addEventListener("pointerout", leave)
    root.addEventListener("focusout", hide)
    document.addEventListener("keydown", key)
    const resize = new ResizeObserver(hide)
    resize.observe(box)
    return () => {
      resize.disconnect()
      document.removeEventListener("keydown", key)
      host.replaceChildren()
    }
  }, [scene, kind, title, choose, tipId])
  useLayoutEffect(() => {
    for (const node of drawing.current.querySelectorAll('[data-type="node"]')) {
      node.setAttribute("aria-pressed", String(node.dataset.id === selected))
    }
  }, [selected])
  return (
    <figure className="hb-shipment-chart">
      <figcaption>{title}</figcaption>
      <div className="hb-shipment-plot" ref={plot}>
        <div ref={drawing} />
        <div ref={tooltip} id={tipId} className="hb-shipment-tip" role="tooltip" hidden />
      </div>
    </figure>
  )
}

export default function TransferExample() {
  const [selected, choose] = useState(endpoints[0].id)
  const node = endpoints.find((n) => n.id === selected)
  return (
    <section className="hb-shipment" aria-label="Shipment comparison">
      <p>
        Both diagrams show crates sent among four locations. Hover, focus or tap a location in
        either chart to read its totals. Inspect a link to read its shipment.
      </p>
      <div className="hb-shipment-grid">
        <ShipmentChart
          title="Circular Sankey"
          kind="circular"
          scene={sankey}
          selected={selected}
          choose={choose}
        />
        <ShipmentChart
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
