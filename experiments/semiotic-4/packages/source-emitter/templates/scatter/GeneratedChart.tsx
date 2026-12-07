import { useState } from "react"
import { Scatterplot } from "@semiotic-experiment/scatter-react"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import type { ScatterInput } from "@semiotic-experiment/scatter-host"
import type { AnimationSpec } from "@semiotic-experiment/scatter-host"
import motion from "./animation.json"
import input from "./request.json"
import snapshot from "./fallback.json"
import type { ScatterFallback } from "./fallback"

export function GeneratedChart({ request, fallback, animation, renderer, onChartChange }: { renderer?: "canvas" | "svg", animation?: AnimationSpec, request?: ScatterInput, fallback?: ScatterFallback, onChartChange?: (chart: FrameworkScatter | null) => void }) {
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
    <Scatterplot renderer={renderer} animation={animation ?? request?.animation ?? motion as AnimationSpec} request={request ?? input as ScatterInput} autoResize onChartChange={chart => {
      setReady(!!chart)
      onChartChange?.(chart)
    }} />
  </>
}
