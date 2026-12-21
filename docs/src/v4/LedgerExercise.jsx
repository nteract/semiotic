import React, { useLayoutEffect, useRef, useState } from "react"
import { mountChart } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { judgeReading, readingLedgers, readingQuestions } from "../../../experiments/semiotic-4/examples/ledger-readings.mjs"
import "./ledger-exercise.css"

const names = { orders: "Regional orders", books: "Library stock" }
const fields = { "before-leader": "Leader before", "after-leader": "Leader after", swing: "Size of swing", record: "Changed ID" }
const verdicts = {
  correctClaim: "Correct", correctAbstention: "Right to abstain", missedAnswer: "Shown in the evidence",
  incorrectClaim: "Incorrect", unsupportedClaim: "Unsupported guess",
}
const unknown = "Can’t tell"

function TotalsChart({ snapshot }) {
  const host = useRef(null)
  const [error, setError] = useState("")
  useLayoutEffect(() => {
    let active = true
    const totals = new Map(snapshot.evidence.totals.map(row => [row.category, row.value]))
    const chart = mountChart(host.current, snapshot.chart, {
      animation: false, renderer: "svg",
      tooltip: ({ id }) => id + " · " + totals.get(id) + " " + snapshot.evidence.unit,
    })
    chart.ready.catch(e => { if (active) setError(e.message) })
    return () => { active = false; chart.dispose() }
  }, [snapshot])
  return <section aria-label={snapshot.chart.labels.title + " totals"}>
    {error && <p role="alert">{error}</p>}
    <div className="v4-quickstart-plot" ref={host} />
  </section>
}

function Ledger({ before, after }) {
  const current = new Map(after.evidence.records.map(row => [row.id, row]))
  const entry = row => row.category + " " + (row.omission ? "(missing)" : row.value)
  return <table>
    <caption>Records in {before.evidence.unit} · missing values excluded</caption>
    <thead><tr><th scope="col">ID</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
    <tbody>{before.evidence.records.map(row => <tr key={row.id}>
      <th scope="row">{row.id}</th><td>{entry(row)}</td><td>{entry(current.get(row.id))}</td>
    </tr>)}</tbody>
  </table>
}

function Answer({ name, change, previous }) {
  const [skip, setSkip] = useState(previous === null)
  const label = fields[name]
  if (name.endsWith("-leader")) return <label>{label}
    <select name={name} required defaultValue={previous === null ? "unknown" : previous ?? ""}>
      <option value="">Choose</option><option>{change.left}</option><option>{change.right}</option>
      <option>Tie</option><option value="unknown">{unknown}</option>
    </select>
  </label>
  return <div>
    <label>{label}{name === "swing" && " (" + change.unit + ")"}
      <input name={name} required disabled={skip} defaultValue={previous ?? ""}
        {...(name === "swing" ? { type: "number", min: 0 } : { maxLength: 32, pattern: ".*\\S.*" })} />
    </label>
    <label><input type="checkbox" checked={skip} aria-label={label + " · " + unknown}
      onChange={e => setSkip(e.target.checked)} /> {unknown}</label>
  </div>
}

function readAttempt(form, ledger, revealed) {
  const values = new FormData(form)
  const records = ledger.before.evidence.records
  const answers = {}
  for (const q of readingQuestions(ledger.change)) {
    if (!Object.hasOwn(fields, q.id)) continue
    const raw = values.get(q.id)?.trim()
    let value = raw ?? null
    if (q.id === "record" && raw) {
      // Keep arbitrary free text out of the downloadable record.
      value = records.find(row => row.id.toLowerCase() === raw.toLowerCase())?.id ?? "Other ID"
    } else if (q.id === "swing" && raw) value = Number(raw)
    else if (raw === "unknown") value = null
    answers[q.id] = { value, outcome: judgeReading(q, value, revealed) }
  }
  return { ledger: ledger.id, evidence: revealed ? "totals-and-records" : "totals", confidence: values.get("confidence"), answers }
}

function Review({ ledgers, attempts }) {
  const download = JSON.stringify({ version: 1, attempts }, null, 2)
  const result = ({ value, outcome }) => <>{value ?? unknown} <small>{verdicts[outcome]}</small></>
  return <>
    <p>Totals establish the lead and the swing. Even a lucky guess about the ID needs a record to support it.</p>
    {ledgers.map(({ id, change }, i) => {
      const [first, second] = attempts.slice(i * 2, i * 2 + 2)
      return <div key={id}>
        <h3>{names[id]}</h3>
        <p>{change.before.leader} led by {Math.abs(change.before.margin)} {change.unit}.
          {" "}{change.after.leader} then led by {Math.abs(change.after.margin)} {change.unit}.
          {" "}{change.changes[0].sourceId} moved the gap by {Math.abs(change.shift)} {change.unit}.</p>
        <table>
          <caption>Your readings · {names[id]}</caption>
          <thead><tr><th scope="col">Question</th><th scope="col">Totals</th><th scope="col">With records</th></tr></thead>
          <tbody>{Object.entries(fields).map(([key, label]) => <tr key={key}>
            <th scope="row">{label}</th><td>{result(first.answers[key])}</td><td>{result(second.answers[key])}</td>
          </tr>)}
          <tr><th scope="row">Confidence</th><td>{first.confidence}</td><td>{second.confidence}</td></tr></tbody>
        </table>
      </div>
    })}
    <a download="ledger-readings.json" href={"data:application/json;charset=utf-8," + encodeURIComponent(download)}>Save my readings</a>
  </>
}

function Session({ ledgers, close }) {
  const [attempts, setAttempts] = useState([])
  const dialog = useRef(null)
  const heading = useRef(null)
  const ledger = ledgers[Math.floor(attempts.length / 2)]
  const revealed = attempts.length % 2 === 1
  useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    heading.current.focus()
    dialog.current.scrollTop = 0
  }, [attempts])
  return <dialog className="ledger-session" aria-labelledby="ledger-title" ref={dialog}
    onCancel={event => {
      // Unmount before restoring focus. A queued native close can otherwise
      // clear a new session started as soon as focus returns to its button.
      event.preventDefault()
      close()
    }}>
    <header>
      <span>{ledger ? "Reading " + (attempts.length + 1) + " of 4" : "Results"}</span>
      <button type="button" onClick={close}>Close</button>
    </header>
    <h2 id="ledger-title" tabIndex={-1} ref={heading}>
      {ledger ? names[ledger.id] + (revealed ? " · with records" : " · totals only") : "What did the records change?"}
    </h2>
    {ledger ? <>
      <p>{revealed ? "Check your answers against the records. Keep or revise each one."
        : "Use only these totals. Choose “Can’t tell” for anything they leave open. You’ll see the records on the next pass."}</p>
      <div className="ledger-pair" key={ledger.id}>
        <TotalsChart snapshot={ledger.before} /><TotalsChart snapshot={ledger.after} />
      </div>
      {revealed && <Ledger {...ledger} />}
      <form key={attempts.length} autoComplete="off" onSubmit={event => {
        event.preventDefault()
        setAttempts([...attempts, readAttempt(event.currentTarget, ledger, revealed)])
      }}>
        <p>How far did the difference ({ledger.change.left} minus {ledger.change.right}) move?
          Give the size of the swing and identify the record that changed.</p>
        <div className="ledger-fields">
          {Object.keys(fields).map(name => <Answer key={name} name={name} change={ledger.change}
            previous={revealed ? attempts.at(-1).answers[name].value : undefined} />)}
        </div>
        <label>Confidence in this reading
          <select name="confidence" required defaultValue="">
            <option value="">Choose</option><option>Low</option><option>Medium</option><option>High</option>
          </select>
        </label>
        <button type="submit">{!revealed ? "Show records" : attempts.length === 1 ? "Next ledger" : "Review answers"}</button>
      </form>
    </> : <Review ledgers={ledgers} attempts={attempts} />}
    <small>Answers stay on this page. Closing clears this session.</small>
  </dialog>
}

export default function LedgerExercise({ startWith }) {
  const [ledgers, setLedgers] = useState(() => {
    if (!startWith) return null
    return startWith === "books" ? readingLedgers().reverse() : readingLedgers()
  })
  return <div className="ledger-start">
    <strong>Can you tell what changed?</strong>
    <span>Try two ledgers before exploring the dashboard. Start with</span>
    <button type="button" onClick={() => setLedgers(readingLedgers())}>Orders</button>
    <button type="button" onClick={() => setLedgers(readingLedgers().reverse())}>Books</button>
    {ledgers && <Session ledgers={ledgers} close={() => setLedgers(null)} />}
  </div>
}
