import { useState } from "react"
import { Histogram, Heatmap, Waterfall } from "@semiotic-experiment/scatter-react/charts"
import { Line } from "@semiotic-experiment/scatter-react/line"
import { Scatterplot } from "@semiotic-experiment/scatter-react/scatterplot"
import { ChartHandlesByKind, coordinates, histogram, heatmap, readings } from "./readings"

export function App() {
  const [ready, setReady] = useState(0)
  const [charts] = useState(() => new ChartHandlesByKind(setReady))
  const [visible, show] = useState(true)
  const [revisions, setRevisions] = useState("")
  return <main>
    <h1>Chart updates</h1>
    <button onClick={() => show(!visible)}>{visible ? "Hide charts" : "Show charts"}</button>
    <button onClick={async () => setRevisions(await charts.push())}>Push reading</button>
    <output>{revisions}</output><p>Mounted {ready}</p>
    {visible && <>
      <Histogram data={readings} request={histogram} onChartChange={chart => charts.changed("histogram", chart)} />
      <Heatmap data={readings} request={heatmap} onChartChange={chart => charts.changed("heatmap", chart)} />
      <Line data={readings} request={coordinates} onChartChange={chart => charts.changed("line", chart)} />
      <Scatterplot data={readings} request={coordinates} onChartChange={chart => charts.changed("scatterplot", chart)} />
      <Waterfall data={readings} onChartChange={chart => charts.changed("waterfall", chart)} />
    </>}
  </main>
}
