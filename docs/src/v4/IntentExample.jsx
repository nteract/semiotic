import React from "react"
import example from "../../../experiments/semiotic-4/target/docs-assets/frame-intent.json"
import FrameDiagram from "./FrameDiagram.jsx"
import "./intent.css"

const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 })
// One color per department in both drawings, in the order the data names them.
const palette = ["#167d75", "#a36035", "#75518a"]
const colors = new Map(example.departments.map((name, index) => [name, palette[index % palette.length]]))
const colorNode = (node) => colors.get(node?.group) ?? "#55756c"

// Both drawings are shown at one scale, each centered on its own teams, so a
// distance on the left compares with a distance on the right.
const view = { width: 300, height: 200 }
function crop(scene) {
  const xs = scene.nodes.map((node) => node.x)
  const ys = scene.nodes.map((node) => node.y)
  const middle = (values) => (Math.min(...values) + Math.max(...values)) / 2
  return { x: middle(xs) - view.width / 2, y: middle(ys) - view.height / 2, ...view }
}
const needs = { groups: "See groups", connections: "Trace connections" }
const settings = {
  avoidCrossings: "Reduce link crossings",
  shortenLinks: "Keep links short",
  keepGroupsTogether: "Keep groups together",
}

function describe(scene) {
  const nodes = new Map(scene.nodes.map((node) => [node.id, node]))
  const edges = new Map(scene.edges.map((edge) => [edge.id, edge]))
  return (type, id) => {
    if (type === "node") {
      const node = nodes.get(id)
      return node.label + "\nGroup · " + node.group
    }
    const { source, target, records } = edges.get(id)
    const amount = records.reduce((sum, record) => sum + record.value, 0)
    return (
      nodes.get(source).label + " → " + nodes.get(target).label + "\nWork items · " + whole.format(amount)
    )
  }
}

function Drawing({ drawing, title }) {
  const { scene, metrics, aims } = drawing
  return (
    <div className="hb-intent-drawing">
      <FrameDiagram
        kind="force"
        scene={scene}
        title={title}
        measurement={
          <>
            {whole.format(metrics.avoidCrossings)} link{" "}
            {metrics.avoidCrossings === 1 ? "crossing" : "crossings"}
            <br />
            {whole.format(metrics.keepGroupsTogether)} px between members of the same group
          </>
        }
        viewBox={crop(scene)}
        colorNode={colorNode}
        describe={describe(scene)}
      />
      <table className="hb-intent-report" aria-label={title + ": what each reader need chose"}>
        <thead>
          <tr>
            <th scope="col">Reader need</th>
            <th scope="col">Settings chosen</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {aims.map((entry) => (
            <tr key={entry.aim}>
              <th scope="row">{needs[entry.aim]}</th>
              <td>
                {entry.levers
                  .map(({ setting, value }) => settings[setting.replace("goals.", "")] + " " + value)
                  .join(", ")}
              </td>
              <td>
                {entry.outcome === "best"
                  ? "Best of the drawings compared"
                  : "Traded for the need above"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function IntentExample() {
  return (
    <section className="hb-intent" aria-label="Reader priorities comparison">
      <p>
        Eight teams pass work to each other. Both drawings come from the same request. Only the
        order of two reader needs differs: <code>{JSON.stringify(example.groups.priorities)}</code>{" "}
        on the left and <code>{JSON.stringify(example.connections.priorities)}</code> on the right.
        The engine turns the order into the weights it compares drawings by, and reports what
        each need got.
      </p>
      <p>Hover, focus or tap a team or a link in either drawing to read it.</p>
      <ul className="hb-intent-legend" aria-label="Departments">
        {example.departments.map((name) => (
          <li key={name}>
            <span aria-hidden="true" style={{ background: colors.get(name) }} />
            {name}
          </li>
        ))}
      </ul>
      <div className="hb-figure-grid">
        <Drawing drawing={example.groups} title="Groups first" />
        <Drawing drawing={example.connections} title="Connections first" />
      </div>
      <p className="hb-intent-note">
        With groups first, the teams of a department sit together and one pair of links crosses.
        With connections first, no links cross and the departments spread out. Neither is the
        correct drawing. The order says which reading the chart is for.
      </p>
    </section>
  )
}
