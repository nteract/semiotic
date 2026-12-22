import React, { useRef, useState } from "react"
import { deliveryComparison } from "./deliveryComparison.js"
import { money, regionalOrders } from "./regionalOrders.js"

const originalDates = new Map(regionalOrders(false, true).map(row => [row.id, row.day]))

const signed = (n, format) => (n > 0 ? "+" : "") + format(n)

function ComparisonTable({ caption, children }) {
  return (
    <div className="v4-change-scroll" role="region" aria-label={caption + " columns"} tabIndex={0}>
      <table className="v4-change-table">
        <caption>{caption}</caption>
        {children}
      </table>
    </div>
  )
}

function Totals({ change, format }) {
  const { before, after } = change
  return (
    <ComparisonTable caption={change.unit === "USD" ? "Regional totals in USD" : "Stock totals in books"}>
      <thead><tr><th scope="col">{change.unit === "USD" ? "Region" : "Branch"}</th>
        <th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
      <tbody>{["left", "right"].map(side => (
        <tr key={side}><th scope="row">{change[side]}</th>
          <td>{format(before[side])}</td><td>{format(after[side])}</td>
          <td>{signed(after[side] - before[side], format)}</td>
        </tr>
      ))}</tbody>
    </ComparisonTable>
  )
}

function lead(reading) {
  return reading.leader ? reading.leader + " by " + money(Math.abs(reading.margin)) : "Tie"
}

export function ChangeReading({ view, traceOrder, order }) {
  const { change, region, fromDay, throughDay } = view
  const { before, after, changes, shift } = change
  const toward = shift > 0 ? change.left : change.right
  const dates = fromDay === throughDay ? "day " + fromDay : "days " + fromDay + "–" + throughDay
  return (
    <section aria-label="Explain the correction" className="v4-change">
      <div>
        <h3>What changed on {dates}?</h3>
        {change.status === "unavailable" ? <p>{region
          ? "Choose Both regions to compare the leads."
          : "Both regions need a total before and after the correction. Widen the dates to compare them."}</p>
          : <>
            <p><strong>{lead(before)} → {lead(after)}</strong></p>
            <Totals change={change} format={money} />
          </>}
      </div>
      {changes && <div className="v4-change-detail">
        {!changes.length ? <p>The correction leaves both totals unchanged in this interval.</p> : <>
          <h3>{money(Math.abs(shift))} shift toward {toward}</h3>
          {changes.map(row => (
            <div key={row.sourceId}>
              <p><strong>{row.sourceId}</strong> · {row.before.omission ? "Outside the dates" :
                row.before.category + " " + money(row.before.value) + " on day " + originalDates.get(row.sourceId)}
                {" → "}{row.after.omission ? "outside the dates" :
                  row.after.category + " " + money(row.after.value) + " on day " + view.points.find(p => p.id === row.sourceId).day}</p>
              <p>{row.leftDelta !== 0 && <>Removing the old charge adds {money(row.leftDelta)} to {change.left}. </>}
                {row.rightDelta !== 0 && <>The new charge takes {money(-row.rightDelta)} from {change.right}. </>}
                {row.leftDelta && row.rightDelta ? "Both changes count toward the difference." : "Only one charge falls inside these dates."}</p>
              {!row.after.omission && <button type="button" aria-pressed={order === row.sourceId}
                onClick={() => traceOrder(row.sourceId)}>Trace {row.sourceId} across charts</button>}
            </div>
          ))}
        </>}
      </div>}
    </section>
  )
}

export function DeliveryExercise() {
  return (
    <details className="v4-transfer">
      <summary>Try another ledger · Which library branch leads?</summary>
      <DeliveryTask />
    </details>
  )
}

function DeliveryTask() {
  const [{ slips, change, plan, cases }] = useState(deliveryComparison)
  const [log, setLog] = useState(false)
  const logButton = useRef(null)
  const [attempts, setAttempts] = useState([])
  const [consulted, setConsulted] = useState(false)
  const [feedback, setFeedback] = useState("")
  const result = useRef(null)
  const correct = attempts.at(-1)?.correct
  const first = attempts[0]
  function check(event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    if (values.get("delivery") === "unknown") {
      setLog(true)
      setConsulted(true)
      setFeedback("The totals cannot identify the delivery. Compare the destinations in the log, then choose an ID.")
      return
    }
    // Only scored answers need a branch, delivery and shift.
    if (!event.currentTarget.reportValidity()) return
    const leader = values.get("leader") === change.after.leader
    const delivery = values.get("delivery") === change.changes[0].sourceId
    const amount = Number(values.get("amount")) === Math.abs(change.shift)
    const ok = leader && delivery && amount
    setAttempts([...attempts, { correct: ok, leader, delivery, amount, consulted }])
    if (ok) result.current.focus()
    setFeedback(ok ? (attempts.length ? "Recovered after " + attempts.length + " incorrect " + (attempts.length === 1 ? "attempt." : "attempts.") : "Correct on the first try.")
      : !leader ? "Check the After column to find the larger stock."
      : !delivery ? "Look for a delivery whose destination changed. The totals alone cannot identify it."
      : "Count both sides. A delivery leaving one branch also adds books to the other.")
  }
  function reset() {
    logButton.current.focus()
    setAttempts([])
    setLog(false)
    setConsulted(false)
    setFeedback("")
  }
  return (
    <section aria-label="Library delivery challenge" className="v4-change">
      <div>
        <p>The library corrected a delivery destination. Which branch leads now? Which delivery moved, and how far did the lead shift?</p>
        <Totals change={change} format={String} />
        {!log && <p>Keep the totals for the lead. Add the delivery log to identify the shipment.</p>}
        <button ref={logButton} type="button" aria-expanded={log} onClick={() => {
          setLog(!log)
          setConsulted(true)
        }}>
          {log ? "Hide delivery log" : "Show delivery log"}
        </button>
        {log && <ComparisonTable caption="Delivery log · opening stock excluded">
          <thead><tr>{["ID", "Books", "Before", "After"].map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{slips.map(item => <tr key={item.id}><th scope="row">{item.id}</th>
            <td>{item.books}</td><td>{item.branch}</td><td>{item.corrected}</td></tr>)}</tbody>
        </ComparisonTable>}
      </div>
      <div className="v4-change-detail">
        <form noValidate onSubmit={check} onReset={reset} onChange={() => setFeedback("")}>
          <fieldset disabled={correct}>
            <legend>Your reading</legend>
            <label>Leading branch<select name="leader" required defaultValue="">
              <option value="">Choose</option><option>Grove</option><option>Lake</option><option>Tie</option>
            </select></label>
            <label>Moved delivery<select name="delivery" required defaultValue="">
              <option value="">Choose</option><option value="unknown">Need the log</option>
              {slips.map(row => <option key={row.id}>{row.id}</option>)}
            </select></label>
            <label>Shift in books<input name="amount" type="number" min="0" required /></label>
            <button type="submit">Check answer</button>
          </fieldset>
          <div ref={result} tabIndex={-1} role="status" aria-atomic="true">{feedback}</div>
          {correct && <>
            {!attempts.at(-1).consulted && <p>You answered without opening the log. Check it to see which delivery moved.</p>}
            <p>{change.before.leader} led by {Math.abs(change.before.margin)} books. {change.after.leader} now leads by {Math.abs(change.after.margin)}.
              Moving {change.changes[0].sourceId} shifted the gap by {Math.abs(change.shift)} books.</p>
            {!first.correct && <p>Revised since your first try · {[
              !first.leader && "leading branch", !first.delivery && "moved delivery", !first.amount && "shift in books"
            ].filter(Boolean).join(", ")}</p>}
            <p><strong>Why pair {plan.views.join(" and ")}?</strong> Moving {cases[1].change.changes[0].sourceId} instead would give the same totals.
              With {cases[2].change.before.left - change.before.left} more books at Grove to begin with, the same delivery log would leave Grove ahead.</p>
            <button type="reset">Try again</button>
          </>}
        </form>
      </div>
    </section>
  )
}
