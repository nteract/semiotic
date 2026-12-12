import React, { useEffect, useRef, useState } from "react"
import { mountScatterplot } from "../../../experiments/semiotic-4/packages/browser/dist/index.js"
import { mountConnectedScatterplot, mountLine } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { mountHistogram } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import "./quickstart.css"

const mounts = {
  scatter: mountScatterplot,
  line: mountLine,
  "connected-scatterplot": mountConnectedScatterplot,
  histogram: mountHistogram
}

export default function ChartPreview({ chart, spec, height = 168 }) {
  const host = useRef(null)
  const [error, setError] = useState("")
  useEffect(() => {
    const element = host.current
    let owner
    let active = true
    let width
    let version = 0
    setError("")
    async function show() {
      const next = Math.floor(Math.max(175, Math.min(530, element.clientWidth - 104)))
      if (width === next) return
      width = next
      const ticket = ++version
      owner?.dispose()
      const panel = document.createElement("div")
      element.replaceChildren(panel)
      const request = { ...spec, plot: { width, height } }
      const view = await mounts[chart](panel, request, { renderer: "svg", animation: false })
      if (!active || version !== ticket) return view.dispose()
      owner = view
      try {
        await view.ready
      } catch (error) {
        if (version === ticket) throw error
      }
    }
    let frame
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        show().catch(reason => { if (active) setError(reason.message) })
      })
    })
    observer.observe(element)
    return () => { active = false; cancelAnimationFrame(frame); observer.disconnect(); owner?.dispose() }
  }, [chart, spec, height])
  return <>
    {error && <p role="alert">{error}</p>}
    <div className="v4-quickstart-plot" ref={host} />
  </>
}
