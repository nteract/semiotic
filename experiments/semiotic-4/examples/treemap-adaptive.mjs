import { mountTreemap } from "../packages/layout-feed/index.mjs"

// The offline pack embeds the same request and compiled engines.
const embedded = document.querySelector("#embedded-treemap")
const input = embedded
  ? JSON.parse(embedded.textContent)
  : await (await fetch("../fixtures/network/treemap-adaptive.json")).json()
const engine = (id) =>
  new WebAssembly.Module(
    Uint8Array.from(atob(document.getElementById(id).textContent), (c) => c.charCodeAt(0))
  )
const options = embedded ? { source: engine("network-author"), viewSource: engine("rect-view") } : {}
const leaves = input.nodes.slice(1)
const inks = ["#164452", "#307678", "#7aaaa1", "#bdd4bc", "#e95414"]
const styleRules = leaves.map(({ id, value }, i) => {
  const key = document.createElement("li")
  key.style.setProperty("--ink", inks[i])
  key.textContent = id[0].toUpperCase() + id.slice(1) + " " + value
  document.querySelector(".key").append(key)
  return { when: { field: "id", eq: id }, style: { fill: inks[i] } }
})
const planName = (name) =>
  name.replace(/^Windmill .+\/(\d+)$/, "Windmill · shift $1").replace("Binary: ", "Binary · ")
const choices = document.querySelector("select")
const status = document.querySelector("[role=status]")
const articles = [...document.querySelectorAll("article")]
let charts = []
async function compare() {
  choices.disabled = true
  charts.forEach((chart) => chart.dispose())
  const tiling = {
    ...input.tiling,
    order: choices.value === "strips" ? "strips" : "free",
    searchBudget: choices.value === "free" ? 4 : 0
  }
  charts = await Promise.all(
    articles.map((article, i) =>
      mountTreemap(
        article.querySelector(".chart"),
        {
          title: article.querySelector("h2").textContent,
          nodes: input.nodes,
          styleRules,
          tiling,
          intent: { priorities: i ? ["parts", "separation"] : ["separation", "parts"] }
        },
        options
      )
    )
  )
  const reports = charts.map((chart) => chart.snapshot())
  const pool = reports[0].candidates
  if (JSON.stringify(pool) !== JSON.stringify(reports[1].candidates)) throw Error("Candidate pools differ")
  reports.forEach(({ tilingReport }, i) => {
    const rows = charts[i].semanticScene().table.rows
    const arts = rows.find((row) => row.id === "arts").shape
    const aspect = ({ shape: { width, height } }) => Math.max(width / height, height / width)
    articles[i].querySelector(".plan").textContent = planName(tilingReport.selectedPlan)
    articles[i].querySelector(".numbers").textContent =
      "Arts short side " +
      Math.min(arts.width, arts.height).toFixed(2) +
      " px · Worst aspect " +
      Math.max(...rows.map(aspect)).toFixed(2) +
      " to 1"
  })
  status.textContent =
    "Both charts compared " +
    pool.length +
    " layouts. Find gives room twice the weight of shape. Compare reverses those weights."
  const body = document.querySelector("#pool tbody")
  body.replaceChildren()
  pool.forEach(({ name, metrics }, i) => {
    const row = body.insertRow()
    for (const text of [planName(name), metrics.leaveRoom + " px", metrics.balanceShapes, metrics.keepOrder])
      row.insertCell().textContent = text
    for (const { ranking } of reports) {
      const cell = row.insertCell()
      const value = document.createElement(i === ranking.selected ? "strong" : "span")
      value.textContent = ranking.scores[i].toLocaleString("en-US")
      cell.append(value)
    }
  })
  choices.disabled = false
}
choices.addEventListener("change", compare)
await compare()
