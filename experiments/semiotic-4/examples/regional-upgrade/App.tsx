import { useEffect, useRef, useState } from "react"
import { StaticChart } from "@semiotic/react/static"
import { Scatterplot } from "@semiotic/react/scatter"
import { staticFallback, type StaticFrame } from "@semiotic/static-host"
import { linkReport, loadReport, reportFailure, type Owners, type Report } from "./live.mjs"
import reports from "./reports.json"

type Preview = typeof reports[number]["posted"]["fallback"] | NonNullable<ReturnType<typeof staticFallback>>
const previews = reports.map(snapshot => ({
  daily: staticFallback(snapshot.daily.fallback as unknown as StaticFrame)!,
  regional: staticFallback(snapshot.regional.fallback as unknown as StaticFrame)!
}))

function PreviewTable({ frame }: { frame: Preview }) {
  return <div data-static-fallback="">
    <img src={frame.image} alt={frame.title} style={{ maxWidth: "100%" }} />
    <table>
      <caption>{"caption" in frame ? frame.caption : frame.title}</caption>
      <thead><tr>{frame.columns.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{frame.rows.map((row, i) => <tr key={i}>
        {("cells" in row ? row.cells : row).map((value, j) => <td key={j}>{value}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

export function App() {
  const [shown, show] = useState(0)
  const [pending, request] = useState<number | null>(0)
  const [loaded, load] = useState<{ index: number, report: Report } | null>(null)
  const [owners, attach] = useState<Partial<Owners>>({})
  const [selected, select] = useState<string | null>(null)
  const [failed, setFailed] = useState("")
  const correct = useRef<HTMLButtonElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const ready = !failed && pending === null
  const snapshot = reports[shown]
  const { daily, regional } = previews[shown]

  function fail(error?: unknown) {
    setFailed(reportFailure(error))
    request(null)
    load(null)
    attach({})
    select(null)
  }

  function change(index: number) {
    restoreFocus.current = document.activeElement === (failed ? retry : correct).current
    setFailed("")
    request(index)
  }

  useEffect(() => {
    if (pending !== null || !restoreFocus.current) return
    restoreFocus.current = false
    // Leave a reader who moved on to the download where they are.
    if (document.activeElement === document.body || document.activeElement === correct.current)
      (failed ? retry : correct).current?.focus()
  }, [pending, failed])

  useEffect(() => {
    if (pending === null) return
    const abort = new AbortController()
    loadReport(reports[pending], !!pending, abort.signal).then(
      report => { if (!abort.signal.aborted) load({ index: pending, report }) },
      () => { if (!abort.signal.aborted) fail() })
    return () => abort.abort()
  }, [pending])

  useEffect(() => {
    const { daily, regional, posted } = owners
    if (!loaded || !daily || !regional || !posted) return
    let active = true
    let dispose: (() => void) | undefined
    const refused = (error: unknown) => { if (active) fail(error) }
    linkReport({ daily, regional, posted }, reports[loaded.index], refused).then(stop => {
      if (!active) return stop()
      dispose = stop
      show(loaded.index)
      request(null)
    }, refused)
    return () => { active = false; dispose?.() }
  }, [loaded, owners])

  return <main>
    <h1>Regional orders</h1>
    <p>March 1–4, 2026 · UTC · USD</p>
    <p>Excluded until posted — {snapshot.pending.join(", ")}</p>
    <button ref={correct} disabled={!ready} onClick={() => change(1 - shown)}>{shown ? "Undo correction" : "Correct refund"}</button>
    {failed && <>
      <p role="alert">{failed}</p>
      <button ref={retry} onClick={() => change(shown)}>Retry interactive report</button>
    </>}
    <p aria-live="polite">{snapshot.refund}</p>
    <section id="daily">
      {!ready && <PreviewTable frame={daily} />}
      {loaded && <div className="interactive" inert={!ready}>
        <StaticChart request={loaded.report.daily} renderer="svg" animation={false} onChartError={fail}
          onChartChange={chart => attach(prev => ({ ...prev, daily: chart ?? undefined }))} />
      </div>}
    </section>
    <section id="regional">
      {!ready && <PreviewTable frame={regional} />}
      {loaded && <div className="interactive" inert={!ready}>
        <StaticChart request={loaded.report.regional} renderer="svg" animation={false} onChartError={fail}
          onChartChange={chart => attach(prev => ({ ...prev, regional: chart ?? undefined }))}
          onChartState={state => select(state.selected?.id ?? null)} />
      </div>}
      <p aria-live="polite">{ready ? selected ? "Selected region — " + selected : "Select a region to inspect it." : ""}</p>
      <a download="regional-totals.svg" href={regional.image}>Save regional totals with order IDs</a>
    </section>
    <section id="posted">
      {!ready && <PreviewTable frame={snapshot.posted.fallback} />}
      {loaded && <div className="interactive" data-static-live="" inert={!ready}>
        <Scatterplot {...loaded.report.posted} renderer="svg" animation={false} autoResize onChartError={fail}
          onChartChange={chart => attach(prev => ({ ...prev, posted: chart ?? undefined }))} />
      </div>}
    </section>
  </main>
}
