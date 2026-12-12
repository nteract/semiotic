import story from "../../../../experiments/semiotic-4/target/docs-assets/chart-choice.json"

export const { budgets, days, scores, edges, request } = story
export const [tasks, charts] = story.order
export const names = {
  trend: "Trend",
  correlation: "Relationship",
  "outlier-detection": "Unusual days",
  distribution: "Frequency",
  line: "Line chart",
  "connected-scatterplot": "Connected scatterplot",
  scatter: "Scatterplot",
  histogram: "Histogram"
}
export const goals = {
  trend: "Are trips rising over time?",
  correlation: "Do warmer days bring more trips?",
  "outlier-detection": "Which days stand out?",
  distribution: "How often do we see each trip count range?"
}
export const colors = {
  trend: "#bfa5ff",
  correlation: "#69e0cc",
  "outlier-detection": "#ffa37e",
  distribution: "#f8d775"
}
export const best = task => Math.max(...charts.map(c => scores[c][task]))
export const gap = (chart, task) => best(task) - scores[chart][task]
export const points = n => n + (n === 1 ? " point" : " points")

// Enumerating six pairs is small enough to let a reader audit the optimum
// directly. Use the original task winners even when a pair excludes them.
export const pairs = charts.flatMap((a, i) => charts.slice(i + 1).map(b => {
  const gaps = tasks.map(t => Math.min(gap(a, t), gap(b, t)))
  return { a, b, gaps, worst: Math.max(...gaps) }
}))
