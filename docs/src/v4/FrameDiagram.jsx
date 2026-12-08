import React, { useId, useLayoutEffect, useRef } from "react"
import { buildDrawing } from "../../../experiments/semiotic-4/examples/network-author/drawing.js"
import { presentReview } from "../../../experiments/semiotic-4/examples/review-canvas.mjs"
import { useDiagramRenderer } from "./RendererReference.jsx"
import "./frameDiagram.css"

export default function FrameDiagram({
  kind,
  scene,
  title,
  measurement,
  viewBox,
  colorNode,
  colorEdge,
  describe,
  selected,
  choose,
}) {
  const renderer = useDiagramRenderer()
  const plot = useRef(null)
  const drawing = useRef(null)
  const tooltip = useRef(null)
  const canvas = useRef(null)
  const selection = useRef(selected)
  const tipId = useId()
  useLayoutEffect(() => {
    const host = drawing.current
    const tip = tooltip.current
    const box = plot.current
    const { root } = buildDrawing(scene, { ...scene, kind }, undefined, title, colorNode, colorEdge)
    if (viewBox) {
      const { x, y, width, height } = viewBox
      root.setAttribute("viewBox", [x, y, width, height].join(" "))
      for (const mark of root.querySelectorAll('[data-type="node"]')) {
        const node = scene.nodes.find((entry) => entry.id === mark.dataset.id)
        if (node.x < x || node.x > x + width || node.y < y || node.y > y + height) {
          mark.removeAttribute("tabindex")
          mark.setAttribute("aria-hidden", "true")
        }
      }
    }
    host.replaceChildren(root)
    for (const mark of root.querySelectorAll(".mark")) {
      if (!choose || mark.dataset.type === "edge") {
        mark.setAttribute("role", "img")
        mark.removeAttribute("aria-pressed")
      }
      if (describe) {
        mark.dataset.info = describe(mark.dataset.type, mark.dataset.id)
        mark.setAttribute("aria-label", mark.dataset.info.replaceAll("\n", ". "))
      }
    }
    let active
    function hide() {
      active?.removeAttribute("aria-describedby")
      active = undefined
      tip.hidden = true
    }
    function read(mark, point) {
      if (!mark) return
      hide()
      active = mark
      if (mark.dataset.type === "node") choose?.(mark.dataset.id)
      mark.setAttribute("aria-describedby", tipId)
      tip.textContent = mark.dataset.info
      tip.hidden = false
      const bounds = box.getBoundingClientRect()
      const target = mark.getBoundingClientRect()
      const centerX = (Math.max(bounds.left, target.left) + Math.min(bounds.right, target.right)) / 2
      const centerY = (Math.max(bounds.top, target.top) + Math.min(bounds.bottom, target.bottom)) / 2
      const x = (point?.x ?? centerX) - bounds.left
      const y = (point?.y ?? centerY) - bounds.top
      tip.style.left = Math.max(3, Math.min(x + 9, box.clientWidth - tip.offsetWidth - 3)) + "px"
      tip.style.top = Math.max(3, Math.min(y + 9, box.clientHeight - tip.offsetHeight - 3)) + "px"
    }
    function show(event) {
      read(
        event.target.closest(".mark"),
        event.type === "focusin" || event.type === "keydown"
          ? undefined
          : { x: event.clientX, y: event.clientY },
      )
    }
    canvas.current = presentReview(root, {
      renderer,
      selector: '.mark:not([aria-hidden="true"])',
      tooltip: tip,
      inspect: (mark, point) => (mark ? read(mark, point) : hide()),
      selected: choose
        ? (mark) => mark.dataset.type !== "node" || mark.dataset.id === selection.current
        : undefined,
    })
    if (canvas.current)
      return () => {
        canvas.current.dispose()
        canvas.current = null
        hide()
        host.replaceChildren()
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
      hide()
      resize.disconnect()
      document.removeEventListener("keydown", key)
      host.replaceChildren()
    }
  }, [scene, kind, title, choose, tipId, colorNode, colorEdge, describe, viewBox, renderer])
  useLayoutEffect(() => {
    if (!choose) return
    selection.current = selected
    if (canvas.current) {
      canvas.current.paint()
      return
    }
    for (const node of drawing.current.querySelectorAll('[data-type="node"]')) {
      node.setAttribute("aria-pressed", String(node.dataset.id === selected))
    }
  }, [selected, choose, scene])
  return (
    <figure className="hb-frame-diagram" aria-label={title}>
      <figcaption>
        {title}
        {measurement && <span>{measurement}</span>}
      </figcaption>
      <div className="hb-figure-plot" ref={plot}>
        <div ref={drawing} />
        <div ref={tooltip} id={tipId} className="hb-figure-tip" role="tooltip" hidden />
      </div>
    </figure>
  )
}
