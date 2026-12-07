import { useState } from "react"
import { Scatterplot } from "@semiotic-experiment/scatter-react"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import { appendTrip, tripChart, trips } from "./demo"

export function App() {
  const [renderer, setRenderer] = useState<"svg" | "canvas">("canvas")
  const [execution, setExecution] = useState<"main" | "worker">("main")
  const [mounted, setMounted] = useState(true)
  const [data, setData] = useState(trips)
  const [chart, setChart] = useState<FrameworkScatter | null>(null)
  return <main>
    <h1>React scatterplot</h1>
    <form onSubmit={event => event.preventDefault()}>
      <label>Renderer<select value={renderer} onChange={e => setRenderer(e.target.value as typeof renderer)}>
        <option value="canvas">Canvas</option><option value="svg">SVG</option></select></label>
      <label>Execution<select value={execution} onChange={e => setExecution(e.target.value as typeof execution)}>
        <option value="main">Main thread</option><option value="worker">Worker</option></select></label>
      <button type="button" disabled={!chart} onClick={() => chart && appendTrip(chart)}>Add trip</button>
      <button type="button" disabled={!chart} onClick={() => setData([...trips])}>Restore trips</button>
      <button type="button" onClick={() => setMounted(!mounted)}>{mounted ? "Unmount chart" : "Mount chart"}</button>
    </form>
    {/* The request is a new object on every render. The chart stays mounted. */}
    <section id="chart">{mounted && <Scatterplot request={{ ...tripChart }} data={data} renderer={renderer} execution={execution}
      autoResize onChartChange={setChart} />}</section>
  </main>
}
