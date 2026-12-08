import React, { useEffect, useRef, useState } from "react"
import { RendererReference, useDiagramRenderer } from "./RendererReference.jsx"
import { mountConnectedScatterplot } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"

export default function ConnectedScatterDemo({ request, next }) {
  const renderer = useDiagramRenderer()
  const element = useRef(null)
  const owner = useRef(null)
  const [state, setState] = useState("loading")
  const [error, setError] = useState("")

  useEffect(() => {
    const chart = mountConnectedScatterplot(element.current, request, { renderer })
    owner.current = chart
    chart.ready.then(
      () => { if (owner.current === chart) setState("ready") },
      (reason) => { if (owner.current === chart) setError(reason.message) },
    )
    return () => {
      owner.current = null
      chart.dispose()
    }
  }, [request, renderer])

  async function push() {
    const chart = owner.current
    setState("pushing")
    try {
      await chart.push(next)
      if (owner.current === chart) setState("pushed")
    } catch (reason) {
      if (owner.current === chart) setError(reason.message)
    }
  }

  return (
    <section aria-label="Shop inventory example">
      <p>Hover a day or focus the plot and use the arrow keys to follow the readings. Push Thursday to keep the three newest days.</p>
      <p><RendererReference /></p>
      <div className="v4-quickstart-example">
        <div className="v4-quickstart-controls">
          <button type="button" disabled={state !== "ready"} onClick={push}>Push Thursday</button>
          <span role="status">{state === "pushed" ? "Monday left the window." : ""}</span>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="v4-quickstart-plot" ref={element} />
      </div>
    </section>
  )
}
