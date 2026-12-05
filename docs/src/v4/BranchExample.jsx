import React, { useState } from "react"
import examples from "../../../experiments/semiotic-4/target/docs-assets/frame-branches.json"
import FrameDiagram from "./FrameDiagram.jsx"
import "./branches.css"

const pixels = new Intl.NumberFormat("en", { maximumFractionDigits: 3 })
const distance = (millipixels) => pixels.format(millipixels / 1000) + " px"

const lengthInPixels = new Intl.NumberFormat("en", { maximumFractionDigits: 1 })

// Measure the straight segments in the native drawing.
function straightLength(scene) {
  const nodes = new Map(scene.nodes.map((node) => [node.id, node]))
  return scene.edges.reduce((length, { source, target }) => {
    const a = nodes.get(source),
      b = nodes.get(target)
    return length + Math.hypot(b.x - a.x, b.y - a.y)
  }, 0)
}

function BranchDrawing({ kind, scene, title, total, straight }) {
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]))
  const edges = new Map(scene.edges.map((e) => [e.id, e]))
  const parents = new Set(scene.nodes.map((n) => n.parent))
  // Keep label text inside the drawing at its outermost leaf slots.
  const drawing = {
    ...scene,
    nodes: scene.nodes.map((node) => ({
      ...node,
      labelX: Math.max(42, Math.min(scene.width - 42, node.x)),
      labelY: node.y >= scene.height - 40 ? node.y - 15 : undefined,
    })),
  }
  function describe(type, id) {
    if (type === "node") {
      const node = nodes.get(id)
      const position = "Horizontal position · " + pixels.format(node.x) + " px"
      return [
        node.label,
        node.parent ? "Parent · " + nodes.get(node.parent).label : "Root",
        position,
      ].join("\n")
    }
    const { source, target } = edges.get(id)
    const a = nodes.get(source)
    const b = nodes.get(target)
    return (
      a.label +
      " → " +
      b.label +
      "\nHorizontal travel · " +
      pixels.format(Math.abs(b.x - a.x)) +
      " px"
    )
  }
  return (
    <FrameDiagram
      kind={kind}
      scene={drawing}
      title={title}
      measurement={
        <>
          {distance(total)} total horizontal travel
          <br />
          {lengthInPixels.format(straight)} px total straight-link length
        </>
      }
      colorNode={(node) => (parents.has(node.id) ? "#176762" : "#73468c")}
      describe={describe}
    />
  )
}

export default function BranchExample() {
  const [kind, setKind] = useState("tree")
  const [menu, setMenu] = useState("uneven")
  const example = examples[menu][kind]
  const { horizontalTravel, midpointTravel, lowerBound } = example
  const saving = midpointTravel - horizontalTravel
  const centeredLength = straightLength(example.midpoint)
  const optimizedLength = straightLength(example.optimized)
  const extraLength = optimizedLength - centeredLength
  return (
    <section className="hb-branch" aria-label="Branch layout comparison">
      <p>
        Each link joins a page to its parent. Its horizontal travel is the distance between their
        horizontal positions. The Hierarchies frame can move the parents to minimize the sum across
        all links while keeping each leaf in place and every node on its row.
      </p>
      <div className="hb-branch-controls">
        <label>
          Chart
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="tree">Tree</option>
            <option value="cluster">Cluster</option>
          </select>
        </label>
        <label>
          Site menu
          <select value={menu} onChange={(event) => setMenu(event.target.value)}>
            <option value="uneven">Nested shop menu</option>
            <option value="mixed">Link-length tradeoff</option>
            <option value="shallow">Single-level menu</option>
          </select>
        </label>
      </div>
      <p>
        {kind === "tree"
          ? "The tree gives each depth its own row."
          : "The cluster lines up the leaves on the bottom row."}{" "}
        Hover, focus or tap a branch in either drawing to read its contribution.
      </p>
      <div className="hb-figure-grid">
        <BranchDrawing
          kind={kind}
          scene={example.midpoint}
          title="Midpoint placement"
          total={midpointTravel}
          straight={centeredLength}
        />
        <BranchDrawing
          kind={kind}
          scene={example.optimized}
          title="Minimum horizontal travel"
          total={horizontalTravel}
          straight={optimizedLength}
        />
      </div>
      <output className="hb-branch-result" aria-label="Branch travel comparison">
        {saving > 0 ? (
          <>
            <strong>{distance(saving)} less horizontal travel</strong>
            {" (" + Math.round((100 * saving) / midpointTravel) + "%). "}
          </>
        ) : (
          <strong>The midpoint already achieves the minimum. </strong>
        )}
        With the leaves where they are, no positions for the branch points give less than {distance(lowerBound)} of horizontal travel across the 600 px drawing.
        {extraLength > 0.05 &&
          " The straight links are " +
            lengthInPixels.format(extraLength) +
            " px longer in total, so keeping the midpoint can be a useful choice here."}
      </output>
    </section>
  )
}
