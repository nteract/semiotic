import { useMemo, useState } from "react"
import { BumpChart, Histogram, Heatmap, Waterfall } from "@semiotic-experiment/scatter-react/charts"
import { ConnectedScatterplot, Line } from "@semiotic-experiment/scatter-react/line"
import { Scatterplot } from "@semiotic-experiment/scatter-react/scatterplot"
import { ChartHandlesByKind, chosen, connectedPoint, coordinates, histogram, heatmap, ranked, ranks, readings, replaced } from "./readings"

export function App() {
  const [ready, setReady] = useState(0)
  const [charts] = useState(() => new ChartHandlesByKind(setReady))
  const [visible, show] = useState(true)
  const [revisions, setRevisions] = useState("")
  const [renderer, setRenderer] = useState<"svg" | "canvas">()
  const [rows, setRows] = useState(readings)
  const path = useMemo(() => rows.map(connectedPoint), [rows])
  const [chose, setChose] = useState("none")
  return <main>
    <h1>Chart updates</h1>
    <button onClick={() => show(!visible)}>{visible ? "Hide charts" : "Show charts"}</button>
    <button onClick={async () => setRevisions(await charts.push())}>Push reading</button>
    <button onClick={() => setRows(replaced)}>Replace readings</button>
    <button onClick={() => setRenderer(renderer === "svg" ? undefined : "svg")}>Switch renderer</button>
    <output>{revisions}</output><p>Mounted {ready}</p><p data-chosen>{chose}</p>
    {visible && <>
      {/* Each request is a new object on every render. The charts stay mounted. */}
      <Histogram renderer={renderer} data={rows} request={{ ...histogram }} onChartChange={chart => charts.changed("histogram", chart)} />
      <Heatmap renderer={renderer} data={rows} request={{ ...heatmap }} onChartChange={chart => charts.changed("heatmap", chart)} />
      <Line renderer={renderer} data={rows} request={{ ...coordinates }} onChartChange={chart => charts.changed("line", chart)} />
      <ConnectedScatterplot renderer={renderer} data={path} onChartChange={chart => charts.connected(chart)} />
      <Scatterplot renderer={renderer} data={rows} request={{ ...coordinates }} onChartChange={chart => charts.changed("scatterplot", chart)} />
      <Waterfall renderer={renderer} data={rows} onChartChange={chart => charts.changed("waterfall", chart)} />
      {/* The tooltip and the state listener are new functions on every render. The chart stays mounted. */}
      <BumpChart data={ranks} request={{ ...ranked }} tooltip={reading => "Reading: " + reading.text} onChartState={state => setChose(chosen(state))} />
    </>}
  </main>
}
