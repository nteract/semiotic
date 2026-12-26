import React from "react"
import { Bipartite } from "@semiotic-experiment/scatter-react/presentation"
import { best, charts, colors, edges, gap, goals, names, points, scores, tasks } from "./choice.js"

const paths = {
  line: "M1 21 L8 9 L14 14 L23 3",
  "connected-scatterplot": "M3 20 L15 13 L7 7 L21 3",
  histogram: "M2 21 V15 H8 V5 H15 V10 H22 V21 Z M8 15 V21 M15 10 V21"
}
function Glyph({ chart }) {
  return <g fill="none" stroke="currentColor" strokeWidth="2">
    {paths[chart] && <path d={paths[chart]} />}
    {chart.includes("scatter") && [[3, 20], [15, 13], [7, 7], [21, 3]].map(([cx, cy]) =>
      <circle key={cx} cx={cx} cy={cy} r="2.5" fill="currentColor" stroke="none" />
    )}
  </g>
}

export default function ChoiceNetwork({ decision, onPreview }) {
  const { possibleTasks, bestNow } = decision
  return <Bipartite className="choice-network" tooltipClass="choice-tip"
    title="How four charts serve four goals" headings={["GOALS", "CHARTS"]}
    selected={bestNow} onPreview={onPreview}
    edges={edges.map(edge => {
      const { source, target, score } = edge
      const behind = gap(target, source)
      return { ...edge, label: names[source] + " → " + names[target],
        detail: score + " of 5 · " + (behind ? points(behind) + " behind the leader." : "Best for this goal.") }
    })}
    sources={tasks.map(id => {
      const winner = charts.find(c => scores[c][id] === best(id))
      const excluded = !possibleTasks.includes(id)
      return {
        id, color: colors[id], label: goals[id], lines: [names[id]], excluded,
        compact: id === "outlier-detection" ? ["Unusual", "days"] : undefined,
        narrow: { correlation: ["Relation", "to heat"], distribution: ["Ranges"] }[id],
        detail: (excluded ? "Ruled out. " : "") + names[winner] + " leads with " + points(best(id)) + "."
      }
    })}
    targets={charts.map(id => {
      const worst = Math.max(...possibleTasks.map(t => gap(id, t)))
      return { id, label: names[id], icon: <Glyph chart={id} />,
        lines: id === "connected-scatterplot" ? names[id].split(" ") : undefined,
        narrow: names[id].split(" "),
        detail: (id === bestNow ? "Recommended. " : "Preview. ") + "Up to " + points(worst) + " below the top score for your goals." }
    })} />
}
