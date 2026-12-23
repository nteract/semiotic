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
        label: config.name, _perspectivePart: "edge" },
      { type: "curved", id: "bend", pathD: "M20 120 Q120 40 220 120", style, datum: { id: "bend" } },
    ],
    edgeHitTesting: true,
  }
}

const host = document.createElement("div")
document.body.prepend(host)
function record(hit, context) {
  if (context?.type === "activate") host.dataset.activations = String(Number(host.dataset.activations ?? 0) + 1)
  host.dataset.event = [context?.type ?? "hover", context?.inputType ?? "pointer",
    hit ? hit.x + "," + hit.y : "empty"].join(" ")
}
function Example() {
  const [name, setName] = React.useState("Original")
  return <>
    <RecipeFrame customNetworkLayout={layout} layoutConfig={{ name }} nodes={[]} edges={[]}
      size={[260, 160]} margin={{ top: 0, bottom: 0, left: 0, right: 0 }}
      tooltipContent={hit => <span>{hit.data.label} At {hit.x},{hit.y}</span>}
      customHoverBehavior={record} customClickBehavior={record} />
    <button onClick={() => setName("Updated")}>Correct edge</button>
  </>
}
createRoot(host).render(<Example />)
