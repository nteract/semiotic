import { useState } from "react"
import { GeneratedChart } from "./scatter/GeneratedChart"
import original from "./scatter/delivery.json"
import revised from "./revised.json"

export function App() {
  const [mounted, setMounted] = useState(true)
  const [renderer, setRenderer] = useState<"svg" | "canvas">()
  const [url, setUrl] = useState(original.asset)
  const [selected, setSelected] = useState<number | null>(null)
  return <main><h1>Snapshot scatterplot</h1>
    <button onClick={() => setMounted(!mounted)}>{mounted ? "Unmount" : "Mount"}</button>
    <button onClick={() => setUrl(url === original.asset ? revised.asset : original.asset)}>Change artifact</button>
    <button onClick={() => setUrl("missing.json")}>Try missing artifact</button>
    <button onClick={() => setRenderer(renderer === "svg" ? undefined : "svg")}>Switch renderer</button>
    <output aria-label="Selected record">{selected ?? "None"}</output>
    <section id="snapshot">{mounted && <GeneratedChart renderer={renderer} artifactUrl={url} onChange={state => setSelected(state.selected)} />}</section>
  </main>
}
