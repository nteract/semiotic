import { useState } from "react"
import { Scatterplot } from "@semiotic-experiment/scatter-react"
import type { ScatterRequest } from "@semiotic-experiment/scatter-host"
import input from "./request.json"
import snapshot from "./fallback.json"
import type { ScatterFallback } from "./fallback"

export function GeneratedChart({ request, fallback }: { request?: ScatterRequest, fallback?: ScatterFallback }) {
  const [ready, setReady] = useState(false)
  const image = fallback ?? (request ? undefined : snapshot)
  return <>
    {!ready && image && <figure data-scatter-fallback="">
      <img src={image.image} alt={image.title} style={{ maxWidth: "100%" }} />
      <table><caption>{image.title}</caption>
        <thead><tr>{image.columns.map((column, i) => <th key={i} scope="col">{column}</th>)}</tr></thead>
        <tbody>{image.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </figure>}
    <Scatterplot request={request ?? input as ScatterRequest} autoResize onChartChange={chart => setReady(!!chart)} />
  </>
}
