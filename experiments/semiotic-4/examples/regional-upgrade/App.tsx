import { useState } from "react"
import { StaticChart, type StaticChartProps } from "@semiotic-experiment/scatter-react/static"
import reports from "./reports.json"

type Snapshot = Required<Pick<StaticChartProps, "request" | "fallback">>
const snapshots = reports as unknown as { daily: Snapshot, regional: Snapshot, refund: string, pending: string[] }[]

export function App() {
  const [corrected, setCorrected] = useState(false)
  const [selected, select] = useState<string | null>(null)
  const { daily, regional, refund, pending } = snapshots[Number(corrected)]
  const svg = regional.fallback.svg
  return <main>
    <h1>Regional orders</h1>
    <p>March 1–4, 2026 · UTC · USD</p>
    <p>Excluded until posted — {pending.join(", ")}</p>
    <button onClick={() => setCorrected(!corrected)}>{corrected ? "Undo correction" : "Correct refund"}</button>
    <p>{refund}</p>
    <section id="daily">
      <StaticChart {...daily} renderer="svg" animation={false} />
    </section>
    <section id="regional">
      <StaticChart {...regional} renderer="svg" animation={false}
        onChartState={state => select(state.selected?.id ?? null)} />
      <p aria-live="polite">{selected ? "Selected region — " + selected : "Select a region to inspect it."}</p>
      <a download="regional-totals.svg" href={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)}>
        Save regional totals with order IDs
      </a>
    </section>
  </main>
}
