import React, { useEffect, useMemo, useRef, useState } from "react"
import { composeMarks, loadContinuity } from "../../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { clues, compareReturns, labels, ledger, recoverRoutes, redraw, routes, stacks } from "../../../../experiments/semiotic-4/examples/book-returns.mjs"
import { Link } from "../routing.jsx"
import StackArt from "../StackArt.jsx"
import BookFlow from "./BookFlow.jsx"
import "./stacks.css"

const steps = ["Read the stacks", "Follow the ribbons", "Leave one clue"]

function Formula({ answer, marks }) {
  function equation(name) {
    const sum = answer.terms.map(({ mark, weight }, i) =>
      (weight < 0 ? " − " : i ? " + " : "") + (Math.abs(weight) === 1 ? "" : Math.abs(weight) + " × ") + name(mark)
    ).join("")
    return answer.divisor === 1 ? sum : `(${sum}) ÷ ${answer.divisor}`
  }
  return <div className="stk-formula">
    <span>{labels[answer.question]} = {equation(k => labels[k])}</span>
    <strong>{equation(k => marks.get(k).value)} = {marks.get(answer.question).value}</strong>
  </div>
}

// Start at one feasible ledger. Follow the actual invisible exchange in
// both directions until another step would require a negative cell.
function possibilities(reader) {
  const initial = ledger(composeMarks)
  const report = compareReturns(reader, initial)
  const { difference, exchange } = report.forward.answers[1]
  const capacity = sign => Math.min(...exchange.filter(({ delta }) => delta * sign < 0)
    .map(({ record, delta }) => Math.floor(initial.get(record).value / Math.abs(delta))))
  const xs = []
  const step = exchange.find(e => e.record === "hh").delta
  for (let i = -capacity(-1); i <= capacity(1); i++) xs.push(initial.get("hh").value + i * step)
  if (difference < 0) xs.reverse()
  return { report, xs, gap: Math.abs(difference) }
}

// Here H means north and R means south. Loans become home addresses,
// returns become workplaces. Only the structure of the question travels.
function Commute({ report }) {
  const [first, answer] = useState(null)
  const [second, solve] = useState(null)
  const printed = { outH: 30, outR: 20, inH: 25, inR: 25, counter: 17 }
  const [, southbound, northbound] = recoverRoutes(report.choices.counter.bridge, printed)
  const net = printed.outH - printed.inH
  const alternative = printed.counter + report.forward.answers[1].difference
  const undecided = "The totals leave it open"
  return <section className="stk-test" aria-label="Try the comparison on a new table">
    <h2>Take it across a river</h2>
    <p>Fifty people commute to work. On the north bank, 30 live and 25 work. On the south bank, 20 live and 25 work. How many people cross the river on the way to work?</p>
    <div className="stk-choices">
      {[String(net), "25", undecided].map(label => <button key={label} aria-pressed={first === label}
        onClick={() => { answer(label); solve(null) }}>{label}</button>)}
    </div>
    <div aria-live="polite">
      {first && <p><strong>{first === undecided ? "Exactly." : "Try connecting the stacks."}</strong> Home and work play the parts of borrowing and returning. The totals tell us {net} more people travel south than north. Both {alternative} and {printed.counter} crossings fit those same totals.</p>}
    </div>
    {first && <>
      <p>A count at the bridge reveals {printed.counter} commuters crossed. How many went from north to south?</p>
      <div className="stk-choices">
        {[northbound, southbound, printed.counter].map(n => <button key={n} aria-pressed={second === n} onClick={() => solve(n)}>{n} southbound</button>)}
      </div>
      <div aria-live="polite">
        {second !== null && <p><strong>{second === southbound ? "You carried the calculation across." :
          second === northbound ? "That’s the northbound group." : "That counts both directions."}</strong> The same recipe that drew the Hill to River ribbon gives ({printed.counter} + {net}) ÷ 2 = {southbound} southbound. The other {northbound} went north.</p>}
      </div>
    </>}
  </section>
}

function Reading({ reader }) {
  const { report, xs, gap } = useMemo(() => possibilities(reader), [reader])
  const [index, move] = useState(() => xs.indexOf(25))
  const [step, go] = useState(0)
  const [clue, choose] = useState("balance")
  const [pin, setPin] = useState(null)
  const navigation = useRef(null)
  const next = () => {
    navigation.current.children[step + 1].focus()
    go(step + 1)
  }
  const bridge = report.choices[clue].bridge
  const marks = useMemo(() => {
    const source = ledger(composeMarks, xs[index])
    if (step !== 2 || !bridge) return source
    const printed = Object.fromEntries([...stacks, ...bridge.annotations].map(id => [id, source.get(id).value]))
    return redraw(composeMarks, bridge, printed)
  }, [index, xs, bridge, step])
  const value = id => marks.get(id).value
  const flows = step === 1 || (step === 2 && Boolean(bridge))
  const selected = flows || !routes.includes(pin) ? pin : null
  const select = id => setPin(pin === id ? null : id)
  const route = routes.includes(selected) ? selected : "hr"
  const low = value("crossing") - index * gap
  const high = low + (xs.length - 1) * gap
  const net = report.forward.answers[0]
  const reverse = report.reverse.answers.find(a => a.question === selected) || report.reverse.answers[0]

  return <>
    <section className="stk-lab" aria-label="Compare the book charts">
      <div className="stk-steps" ref={navigation}>
        {steps.map((label, i) => <button key={label} aria-pressed={step === i} onClick={() => go(i)}>
          <span>0{i + 1}</span> {label}
        </button>)}
      </div>
      <div className="stk-spread">
        <div className="stk-sheet">
          <BookFlow marks={marks} flows={flows} selected={selected} select={select} note={step === 2 && clue} />
          {flows && <div className="stk-routes" role="group" aria-label="Exact route counts">
            {routes.map(id => <button key={id} aria-pressed={selected === id} onClick={() => select(id)}>
              {labels[id]} <b>{value(id)}</b>
            </button>)}
          </div>}
          <p>{flows ? "Ribbon width counts books. Color follows the borrowing branch. Select a route to trace both ends." :
            "Each stack holds the same 100 books. Select a block to carry it into the next view."}</p>
        </div>
        <div className="stk-desk">
          {step === 0 && <>
            <h2>How many go back in the van?</h2>
            <p>Hill lent {value("outH")} books and got {value("inH")} back. Send {value("net")} from River to put both shelves right.</p>
            <Formula answer={net} marks={marks} />
            <p>Now the librarian wants to know how many books came back to the <em>other</em> branch. Would you give the same answer?</p>
            <button className="stk-next" onClick={next}>Open the stacks →</button>
          </>}
          {step === 1 && <>
            <h2>Two trips can cancel.</h2>
            <p>Exchange the destinations of two books, one from each branch. Two more books cross over. The van still carries the same load. A Sankey keeps the pairings that the stacks leave out.</p>
            <div className="stk-tally" aria-live="polite">
              <span><b>{value("net")}</b> in the van</span>
              <span><b>{value("crossing")}</b> changed branches</span>
            </div>
            <label>Swap a pair of returns
              <input type="range" min="0" max={xs.length - 1} value={index} onChange={e => move(Number(e.target.value))}
                aria-valuetext={`${value("crossing")} changed branches, ${value("net")} in the van`} />
            </label>
            <div className="stk-ends">
              <button onClick={() => move(0)}>{low} cross</button>
              <button onClick={() => move(xs.length - 1)}>{high} cross</button>
            </div>
            <p>Try all {xs.length} possible ledgers. Each step changes the count by {gap}. Watch the ends stay still.</p>
            <button className="stk-next" onClick={next}>Fold the ribbons away →</button>
          </>}
          {step === 2 && <>
            <h2>Keep just one number.</h2>
            <p>Imagine filing the two stacks with a single handwritten note. Which note lets tomorrow’s librarian redraw every ribbon?</p>
            <div className="stk-choices" role="group" aria-label="Choose an annotation">
              {clues.map(id => <button key={id} aria-pressed={clue === id} onClick={() => choose(id)}>{labels[id]}</button>)}
            </div>
            <div aria-live="polite">
              {bridge ? <>
                <p><strong>All {bridge.answers.length} routes recovered.</strong> We redrew them using just the stacks and your note. {clue === "counter" ?
                  "The count tells you the sum of the two crossing routes. The shortfall gives their difference." :
                  "Subtract the books that stayed at Hill from each Hill total. That gives both crossing routes."} Select a route for its calculation.</p>
                <Formula marks={marks} answer={bridge.answers.find(a => a.question === route)} />
              </> : <p><strong>Still {xs.length} possible ledgers.</strong> This note repeats the subtraction you could already do. It rules out none of the alternatives.</p>}
            </div>
          </>}
        </div>
      </div>
    </section>
    <Commute report={report} />
    <section className="stk-after">
      <div>
        <h2>Run the comparison backwards</h2>
        <p>Every ribbon ends in a block. Sum the ribbons touching one side of a block and you have its height. Open the ribbons and select a block to try it.</p>
        {flows && <Formula marks={marks} answer={reverse} />}
        <p>That direction always works. In the other direction, the bars alone can hide anything from {low} to {high} crossings in steps of {gap}. A route label and a crossing count look quite different, yet either one finishes the picture.</p>
      </div>
      <div>
        <h2>How could a library know?</h2>
        <p>Semiotic looks at which records each mark counts. It can give a recipe for an answer, or show how to swap records so every visible number stays put and the answer changes. One such swap defeats <em>any</em> attempt to read that answer from the stacks alone.</p>
        <p>Lean checks the logic for arbitrary whole counts and the recipes used here. A program can now challenge its own suggestion to simplify a chart. Would it erase something the reader needs? Can one note save it?</p>
        <p>That check covers the arithmetic. Whether people see the connection is a question for readers. <Link to="/v4/reference/chart-metaphors">Explore other chart metaphors</Link> or <Link to="/v4/reference/continuity">try compareViews in your own chart</Link>.</p>
      </div>
    </section>
  </>
}

export default function Stacks() {
  const [reader, setReader] = useState(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    let live = true
    let loaded
    loadContinuity("library-returns").then(r => {
      if (!live) return r.dispose()
      setReader(loaded = r)
    }, () => { if (live) fail(true) })
    return () => { live = false; loaded?.dispose() }
  }, [])
  return <article className="stk">
    <div className="hb-crumb"><Link to="/catalog/examples">Examples</Link><span>/</span>04 · A library ledger</div>
    <header>
      <div>
        <h1>What the stacks <em>forgot</em></h1>
        <p>A Sankey is two stacks that remember which pieces go together. Here are 100 library books, two branches and two questions that sound almost identical.</p>
      </div>
      <StackArt />
    </header>
    {reader ? <Reading reader={reader} /> : <p role="status">{failed ? "The comparison engine could not load. Reload to try again." : "Opening the ledger…"}</p>}
  </article>
}
