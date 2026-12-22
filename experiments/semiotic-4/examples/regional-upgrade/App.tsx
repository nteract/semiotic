import { useState } from "react"
import { StaticChart, type StaticChartProps } from "@semiotic/react/static"
import { Scatterplot, type ScatterplotProps } from "@semiotic/react/scatter"
import reports from "./reports.json"

type Snapshot = Required<Pick<StaticChartProps, "request" | "fallback">>
type Orders = Pick<ScatterplotProps, "request" | "data"> & { fallback: typeof reports[number]["posted"]["fallback"] }
const snapshots = reports as unknown as {
  daily: Snapshot, regional: Snapshot, posted: Orders, refund: string, pending: string[]
}[]

export function App() {
  const [corrected, setCorrected] = useState(false)
  const [selected, select] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const { daily, regional, posted, refund, pending } = snapshots[Number(corrected)]
  const svg = regional.fallback.svg
  const { image, title, columns, rows } = posted.fallback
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
    <section id="posted">
      {!ready && <div data-static-fallback="">
        <img src={image} alt={title} style={{ maxWidth: "100%" }} />
        <table>
          <caption>{title}</caption>
          <thead><tr>{columns.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row[0]}>{row.map((value, i) => <td key={i}>{value}</td>)}</tr>)}</tbody>
        </table>
      </div>}
      <div data-static-live="">
        <Scatterplot renderer="svg" request={posted.request} data={posted.data} animation={false}
          autoResize onChartChange={owner => setReady(!!owner)} />
      </div>
    </section>
  </main>
}
