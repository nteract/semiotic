import { useState } from "react"
import { GeneratedChart as Line } from "./line/GeneratedChart"
import { GeneratedChart as Bar } from "./bar/GeneratedChart"
import { GeneratedChart as Scatter } from "./scatter/GeneratedChart"
import { updated } from "./updated"

export function App() {
  const [revised, setRevised] = useState(false)
  const [mounted, setMounted] = useState(true)
  return <main>
    <h1>Generated React charts</h1>
    <button onClick={() => setRevised(!revised)}>{revised ? "Restore data" : "Update data"}</button>
    <button onClick={() => setMounted(!mounted)}>{mounted ? "Unmount charts" : "Mount charts"}</button>
    {mounted && <>
      <section id="line"><h2>Line</h2><Line request={revised ? updated.line : undefined} /></section>
      <section id="bar"><h2>Bar</h2><Bar request={revised ? updated.bar : undefined} /></section>
      <section id="scatter"><h2>Scatter</h2><Scatter request={revised ? updated.scatter : undefined} /></section>
    </>}
  </main>
}
