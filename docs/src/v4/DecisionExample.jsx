import React, { useState } from "react"
import ChartPreview from "./ChartPreview.jsx"
import example from "../../../experiments/semiotic-4/target/docs-assets/chart-decision.json"
import "./decision.css"

const labels = {
  line: "Line chart",
  scatter: "Scatterplot",
  "connected-scatterplot": "Connected scatterplot"
}
const tasks = {
  trend: "sales over time",
  correlation: "the relationship between visits and sales",
  "outlier-detection": "unusual days"
}
const gap = n => n / 100 + (n === 100 ? " point" : " points")

const specs = Object.fromEntries(Object.entries(example.series).map(([chart, data]) => [chart, {
  data, animation: false,
  title: chart === "line" ? "Sales by day" : "Visits and sales",
  axes: { x: { label: chart === "line" ? "Day" : "Visits" }, y: { label: "Sales" } },
  ...(chart !== "connected-scatterplot" && { seriesLabel: "Days" })
}]))

export default function DecisionExample() {
  const [path, setPath] = useState([])
  const [pinned, setPinned] = useState(false)
  const step = path.reduce((node, answer) => node[answer], example.root)
  const { decision, recommendations } = pinned ? step.pinned : step.open
  const { bestNow, possibleTasks, nextQuestion, worstRegret, guaranteedRegret } = decision
  return (
    <section className="v4-decision v4-quickstart-example" aria-label="Choose a view for the shop">
      <h2>Eight days at a shop</h2>
      <p>We have daily sales and visits. The visit counter failed on Day 6. Which chart should we show before we know what you want to find?</p>
      <div className="decision-grid">
        <div>
          <div role="status" aria-atomic="true" className="decision-status">
            <h3>{labels[bestNow]}</h3>
            <p>Still possible · {possibleTasks.map(t => tasks[t]).join(", ")}</p>
            <p>Worst score gap now · <strong>{gap(worstRegret)}</strong></p>
            {nextQuestion && <p>After one answer · <strong>{gap(guaranteedRegret)}</strong></p>}
            {pinned && <p>Only the line retains Day 6, so the gap is zero among eligible views. It shows sales alone. The missing visit count still prevents a comparison for that day.</p>}
          </div>
          <label className="decision-pin">
            <input type="checkbox" checked={pinned} onChange={event => setPinned(event.target.checked)} />
            Keep Day 6 visible
          </label>
          {nextQuestion && <p className="decision-ask">Are you looking for {nextQuestion.yes.map(t => tasks[t]).join(" or ")}?</p>}
          <div className="v4-quickstart-controls">
            {nextQuestion && ["yes", "no"].map(answer =>
              <button key={answer} onClick={() => setPath([...path, answer])}>{answer === "yes" ? "Yes" : "No"}</button>
            )}
            <button disabled={!path.length && !pinned} onClick={() => { setPath([]); setPinned(false) }}>Start over</button>
          </div>
          <table>
            <caption>Worst gap by eligible view</caption>
            <tbody>{recommendations.map(row => <tr key={row.chart}>
              <th scope="row">{labels[row.chart]}</th>
              <td>{gap(row.decision.worstRegret)}</td>
            </tr>)}</tbody>
          </table>
          <p className="decision-note">The gap compares each choice with the best eligible chart for the same task. Scores come from Semiotic’s published rubric.</p>
        </div>
        <ChartPreview chart={bestNow} spec={specs[bestNow]} />
      </div>
    </section>
  )
}
