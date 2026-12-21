import { useState } from "react"
import { StaticChart, type StaticChartProps } from "@semiotic-experiment/scatter-react/static"
import snapshots from "./regional.json"

const charts = snapshots as unknown as Pick<StaticChartProps, "request" | "fallback">[]

export function App() {
  const [corrected, setCorrected] = useState(true)
  return <main>
    <h1>Regional totals</h1>
    <button onClick={() => setCorrected(!corrected)}>{corrected ? "Undo correction" : "Correct refund"}</button>
    {(["svg", "canvas"] as const).map(renderer =>
      <section key={renderer} id={renderer}>
        <StaticChart {...charts[Number(corrected)]} renderer={renderer} animation={false}
          onChartChange={chart => Object.assign(window, { [renderer + "Chart"]: chart })} />
      </section>)}
  </main>
}
