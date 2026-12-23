import React from "react"
import { createRoot } from "react-dom/client"
import RecipeFrame from "./RecipeFrame.jsx"

// Two edges whose center, control point and pointer are all different.
function layout({ config }) {
  const style = { fill: "none", stroke: "#162939", strokeWidth: 2 }
  return {
    sceneNodes: [],
    sceneEdges: [
      { type: "line", id: "straight", x1: 20, y1: 30, x2: 200, y2: 30, style, datum: { id: "straight", label: config.name },
        label: config.name, interactive: config.disabled !== "one", _perspectivePart: "edge" },
      { type: "curved", id: "bend", pathD: "M20 120 Q120 40 220 120", style, datum: { id: "bend" } },
    ],
    edgeHitTesting: config.disabled !== "all",
  }
}

const host = document.createElement("div")
document.body.prepend(host)
function record(hit, context) {
  if (context?.type === "activate") host.dataset.activations = String(Number(host.dataset.activations ?? 0) + 1)
  host.dataset.event = [context?.type ?? "hover", context?.inputType ?? "pointer",
    hit ? hit.x + "," + hit.y : "empty"].join(" ")
}
function Example({ viewTransform, disabled }) {
  const [name, setName] = React.useState("Original")
  return <>
    <RecipeFrame viewTransform={viewTransform} customNetworkLayout={layout} layoutConfig={{ name, disabled }} nodes={[]} edges={[]}
      size={[260, 160]} margin={{ top: 0, bottom: 0, left: 0, right: 0 }}
      tooltipContent={hit => <span>{hit.data.label} At {hit.x},{hit.y}</span>}
      customHoverBehavior={record} customClickBehavior={record} />
    <button onClick={() => setName("Updated")}>Correct edge</button>
  </>
}
function replacement({ config }) {
  return { sceneNodes: [{ type: "circle", id: config.id, datum: config, cx: 60, cy: 40, r: 10,
    label: config.id, style: { fill: "#162939" } }], sceneEdges: [] }
}

function EarlyUpdate() {
  const [row, setRow] = React.useState({ id: "Original" })
  // Commit the replacement after the child starts mounting, before any
  // promises resolve. This catches mixing a graph with a newer layout.
  React.useLayoutEffect(() => { setRow({ id: "Replacement" }) }, [])
  return <RecipeFrame customNetworkLayout={replacement} layoutConfig={row} nodes={[row]} edges={[]}
    size={[200, 100]} margin={{ top: 0, bottom: 0, left: 0, right: 0 }}
    tooltipContent={hit => <span>{hit.data.id}</span>} />
}

const root = createRoot(host)
export const mountEdges = () => root.render(<Example />)
export const mountTableEdges = disabled => root.render(<Example disabled={disabled} />)
export const mountZoomed = () => root.render(<Example viewTransform={{ k: 0.1, x: 40, y: 20 }} />)
export const replaceDuringMount = () => root.render(<EarlyUpdate />)
