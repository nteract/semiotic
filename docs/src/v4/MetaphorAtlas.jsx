import React, { useEffect, useMemo, useRef, useState } from "react"
import { mountHeatmap } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { binaryCells, evaluate, studies } from "../../../experiments/semiotic-4/examples/metaphor-atlas.mjs"
import QuestionShelf, { shelfResult } from "./QuestionShelf.jsx"
import { Link } from "./routing.jsx"
import "./metaphor-atlas.css"

const profile = studies.find(s => s.id === "profiles")
const alternatives = evaluate(profile, 0, 1).answers.find(q => q.id === "all").from
const branches = ["Hill", "River"]
const books = alternatives.map(i => binaryCells.flatMap(([hour, branch, fresh], cell) =>
  profile.cases[i][cell] ? [{ hour: 9 + hour, branch: branches[branch], fresh }] : []))

function Library() {
  const [ledger, choose] = useState(0)
  const [filtered, filter] = useState(false)
  const [failed, fail] = useState(false)
  const host = useRef(null)
  const visits = books[ledger]
  const visible = useMemo(() => filtered ? visits.filter(v => v.fresh) : visits, [filtered, visits])
  const atRiver = visible.filter(v => v.branch === "River" && v.hour === 10)
  useEffect(() => {
    let live = true, generation = 0, chart
    const node = host.current
    let width = 0
    function paint() {
      if (!node.clientWidth || node.clientWidth === width) return
      width = node.clientWidth
      const current = ++generation
      chart?.dispose()
      chart = undefined
      const mount = document.createElement("div")
      node.replaceChildren(mount)
      mountHeatmap(mount, {
        data: visible, aggregation: "count", showValues: true,
        plot: { width: Math.max(180, Math.min(440, width - 70)), height: 180 },
        // Both ledgers, including first visits only, end in the 10 am bin.
        // Trailing windows give both intervals finite upper bounds.
        xField: "hour", x: { step: 1, bins: 2 },
        yField: "branch", y: { categories: branches }
      }, { renderer: "svg", animation: false, tooltip: m => m.text }).then(result => {
        if (live && current === generation) { chart = result; fail(false) }
        else result.dispose()
      }, () => { if (live && current === generation) fail(true) })
    }
    let pending
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(paint)
    })
    observer.observe(node)
    paint()
    return () => {
      live = false
      cancelAnimationFrame(pending)
      observer.disconnect()
      chart?.dispose()
      node.replaceChildren()
    }
  }, [visible])
  return <section className="ma-demo" aria-label="Library visits">
    <div className="ma-switch">
      <div className="ma-eyebrow">Four visits · two possible ledgers</div>
      <h2>Who came to River at ten?</h2>
      <p>Compare the ledgers. Each branch gets one visit per hour. Each branch sees one new visitor. Each hour brings one new visitor. All three pairs tell identical stories.</p>
      <div className="ma-controls">
        {books.map((_, i) => <button key={i} aria-pressed={i === ledger} onClick={() => choose(i)}>Ledger {i ? "B" : "A"}</button>)}
      </div>
      <label><input type="checkbox" checked={filtered} onChange={e => filter(e.target.checked)} /> Only first visits</label>
    </div>
    <figure>
      <div className="ma-heat" ref={host} />
      {failed && <p role="alert">Heatmap unavailable. Use the ledger below.</p>}
      <figcaption aria-live="polite">River, 10 to 11 am · {atRiver.length} {filtered ? "first " : ""}{atRiver.length === 1 ? "visit" : "visits"}.
        {" "}{filtered ? "Empty cells mean zero." : "Try filtering the very same cells."}</figcaption>
      <details><summary>Read all four records</summary>
        <ul>{visits.map(v => <li key={v.hour + v.branch}>{v.hour} am · {v.branch} · {v.fresh ? "First visit" : "Returning"}</li>)}</ul>
      </details>
    </figure>
  </section>
}

const roles = {
  shared: "Either chart", gained: "Second only", lost: "First only", joint: "Need both", missing: "Still hidden"
}
const size = xs => new Set(xs).size
const describe = value => Array.isArray(value) ? "[" + value.join(", ") + "]" : String(value)

function Investigation({ study, goal, requireGoal, pair: [from = 0, to = 1], compare, substitute }) {
  const report = useMemo(() => evaluate(study, from, to, { [goal]: { required: true } }), [study, from, to, goal])
  const answer = report.answers.find(a => a.id === goal)
  const pair = answer.together || answer.to || answer.from
  const witness = answer.together ? "both charts" : answer.to ? "the second chart" : "the first chart"
  const selector = (name, i, update) => <label>{name}
    <select value={i} onChange={e => update(Number(e.target.value))}>
      {study.charts.map((c, j) => <option key={j} value={j}>{c.label}{c.feature ? " · proposed" : ""}</option>)}
    </select>
  </label>
  return <>
    <div className="ma-pair">
      {selector("Start with", from, i => compare([i, to]))}
      <button aria-label="Reverse comparison" onClick={() => compare([to, from])}>⇄</button>
      {selector("Move to", to, i => compare([from, i]))}
    </div>
    <p>{study.domain}</p>
    <div className="ma-stats">
      {[["source","First"],["target","Second"],["common","In common"],["together","Together"]].map(([key,name]) =>
        <span key={key}>{name} <b>{size(report.classes[key])}</b></span>)}
    </div>
    <p>Distinct cases out of {study.cases.length}. “In common” counts the finest distinctions either view can make on its own. “Together” uses both at once.</p>
    <label>Question the second chart must answer
      <select value={goal} onChange={e => requireGoal(e.target.value)}>
        {Object.entries(study.labels).map(([id,text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>
    <div className="ma-result" aria-live="polite">
      <strong>{roles[answer.role]} · {report.blocked.length ? "Keep more evidence" : "Second chart suffices"}</strong>
      {pair ? <>
        <p>These two datasets look identical to {witness} under the selected readings. Their answers differ.</p>
        {pair.map(i => <div key={i}><code>{describe(study.cases[i])}</code> → <code>{describe(study.signals[goal][i])}</code></div>)}
      </> : <p>Every time two cases differ on this question, each chart distinguishes them.</p>}
    </div>
    <p className="ma-substitute"><b>Can incomplete views recover the answer together?</b>{" "}
      {substitute?.best ? "Yes. Combine " + substitute.best.views.join(" with ") + "." :
        substitute?.partial.length === 1 ? "Only one partial view remains, " + substitute.partial[0] + ". It needs a reading from a more complete chart." :
        substitute ? "Even all the partial views together leave two cases indistinguishable." :
        "Every available view can already answer this question."}{" "}
      <Link to="/v4/reference/insights">Try the search</Link> with an equal cost per view and proposed features excluded.</p>
    <dl>{report.answers.map(a => <div key={a.id}>
      <dt>{study.labels[a.id]}</dt><dd>{roles[a.role]}</dd></div>)}</dl>
    <p>{study.limit}</p>
  </>
}

export default function MetaphorAtlas() {
  const [selection, change] = useState({ index: 1, goal: studies[1].goal, pair: [] })
  const { index, goal, pair } = selection
  const audit = useRef(null)
  function open({ index, goal, pair }) {
    change({ index, goal, pair })
    audit.current.focus({ preventScroll: true })
    audit.current.scrollIntoView({ block: "start", behavior: "instant" })
  }
  return <div className="ma">
    <p>A chart can teach you to read the next one. Try to predict which questions will travel with you. Start with the library in <Link to="/v4/examples/what-the-stacks-forgot">What the stacks forgot</Link>, or try a harder question here.</p>
    <Library />
    <QuestionShelf index={index} goal={goal} open={open} />
    <section className="ma-audit" aria-label="Compare chart readings" ref={audit} tabIndex={-1}>
      <h2>Test a comparison</h2>
      <label>Choose a problem
        <select value={index} onChange={e => {
          const index = Number(e.target.value)
          change({ index, goal: studies[index].goal, pair: [] })
        }}>
          {studies.map((s,i) => <option key={s.id} value={i}>{s.name}</option>)}
        </select>
      </label>
      <Investigation study={studies[index]} pair={pair} goal={goal} substitute={shelfResult(index, goal)}
        compare={pair => change({ ...selection, pair })}
        requireGoal={goal => change({ ...selection, goal })} />
    </section>
  </div>
}
