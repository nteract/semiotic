import React, { useEffect, useRef, useState } from "react"
import { mountChart } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { annotateChartAnswer } from "../../../experiments/semiotic-4/packages/communication/answer.mjs"
import "./quickstart.css"

const opening = { id: "Opening", x: 8, y: 12 }
const sourceRequest = {
  version: 3, chart: "line", plot: { width: 440, height: 160 },
  labels: { title: "Orders across the shift", xLabel: "Hour", yLabel: "Orders" },
  rows: [opening, { id: "Unreported", x: 10, y: null }, { id: "Noon", x: 12, y: 7 }]
}

function AnswerBars({ request }) {
  const element = useRef(null)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    setError("")
    const chart = mountChart(element.current, request)
    chart.ready.catch(reason => { if (active) setError(reason.message) })
    return () => { active = false; chart.dispose() }
  }, [request])
  return <>
    {error && <p role="alert">{error}</p>}
    <div className="v4-quickstart-plot" ref={element} />
  </>
}

export default function CommunicationExample() {
  const element = useRef(null)
  const owner = useRef(null)
  const [answer, setAnswer] = useState(null)
  const [question, setQuestion] = useState("compare")
  const [closed, setClosed] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState("")

  async function ask(chart, kind, pushClosing = false) {
    setBusy(true)
    setError("")
    try {
      if (pushClosing) {
        await chart.push({ id: "Closing", x: 17, y: 19 })
        if (owner.current === chart) setClosed(true)
      }
      const page = await chart.semanticScene(0, 4)
      const query = kind === "compare"
        ? { kind, left: opening.id, right: page.table.rows.at(-1).id, column: 1 }
        : { kind: "extreme", operation: "max", column: 1 }
      const result = await annotateChartAnswer(chart, {
        sourceId: "orders-by-shift", expectedRevision: page.sourceRevision, question: query
      })
      if (owner.current === chart) setAnswer(result.answer)
    } catch (reason) {
      if (owner.current === chart) {
        setAnswer(null)
        setError(reason.message)
      }
    } finally {
      if (owner.current === chart) setBusy(false)
    }
  }

  useEffect(() => {
    const chart = mountChart(element.current, sourceRequest)
    owner.current = chart
    void ask(chart, "compare")
    return () => { owner.current = null; chart.dispose() }
  }, [])

  return (
    <section aria-label="Chart answer example" className="v4-quickstart-example">
      <h2>Ask the shift chart</h2>
      <label>
        Question{" "}
        <select value={question} disabled={busy} onChange={event => {
          const kind = event.target.value
          setQuestion(kind)
          void ask(owner.current, kind)
        }}>
          <option value="compare">How do opening and the latest reading compare?</option>
          <option value="extreme">Which reading has the most orders?</option>
        </select>
      </label>
      <div className="v4-quickstart-controls">
        <button type="button" disabled={busy || closed} onClick={() => ask(owner.current, question, true)}>
          Push closing reading
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div aria-label="Source chart" role="group" className="v4-quickstart-plot" ref={element} />
      <output aria-label="Answer text" className="v4-quickstart-observation">{answer?.text}</output>
      {answer && <>
        <p>Revision {answer.source.revision} cites {answer.citations.map(row =>
          row.id + " (row " + (row.rowIndex + 1) + ")").join(", ")}. The chart omits {answer.evidence.omittedRowCount} reading.</p>
        <div className="v4-quickstart-controls" role="group" aria-label="Inspect cited readings">
          {answer.citations.filter(row => row.plotted).map(row => (
            <button type="button" key={row.rowIndex} disabled={busy} onClick={() => {
              element.current?.querySelector('svg [data-source-id="' + CSS.escape(String(row.id)) + '"]')?.focus()
            }}>Inspect {row.id}</button>
          ))}
        </div>
        {answer.chart && <div role="group" aria-label="Derived answer chart"><AnswerBars request={answer.chart} /></div>}
      </>}
    </section>
  )
}
