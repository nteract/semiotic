import { mount as line } from "./line/chart.js"
import { mount as bar } from "./bar/chart.js"
import { mount as scatter } from "./scatter/chart.js"
import lineRequest from "./line/request.json" with { type: "json" }
import barRequest from "./bar/request.json" with { type: "json" }
import scatterRequest from "./scatter/request.json" with { type: "json" }

const charts = {
  line: line(document.getElementById("line")),
  bar: bar(document.getElementById("bar")),
  scatter: scatter(document.getElementById("scatter"))
}
document.getElementById("change").onclick = () => {
  charts.line.update({ ...lineRequest, rows: [...lineRequest.rows, { id: "extra-line", x: 3, y: 17 }] })
  charts.bar.update({
    ...barRequest,
    rows: [...barRequest.rows, { id: "extra-bar", category: "Additional", value: 17 }]
  })
  charts.scatter.update({
    ...scatterRequest,
    commands: [
      ...scatterRequest.commands,
      {
        op: "append",
        expectedRevision: scatterRequest.commands.length,
        row: { id: "extra-scatter", x: 7, y: 17 }
      }
    ]
  })
}
document.getElementById("dispose").onclick = () => {
  for (const chart of Object.values(charts)) chart.dispose()
  document.getElementById("change").disabled = true
  document.getElementById("dispose").disabled = true
}
