import React, { useState } from "react"
import { DataTable, TableBar } from "@semiotic-experiment/scatter-react/presentation"
import { Link } from "../routing.jsx"
import FerryArt from "../FerryArt.jsx"
import FerryChart from "./FerryChart.jsx"
import { atMix, claims, groups, journeys, long, names, port, rate, readers, recommend, wide } from "./ferry.js"
import "./ferries.css"

const findings = {
  overall: ["Tern leads overall", "Tern brought 156 of 200 trips in on time. Gull managed 67 of 100. That’s an 11 percentage point lead for Tern."],
  exceptions: ["More late arrivals at Tern", "Tern ran twice as many trips. Even with a better overall rate, it had 44 late trips to Gull’s 33. Each late arrival needs a crew."],
  within: ["Gull wins both routes", "Compare the two lines in each column. Gull leads 60% to 50% at sea and 95% to 85% in port. Both margins are ten points."],
  reversal: ["Gull wins twice and loses", "Tern wins overall. Gull leads by ten points on both routes. The difference is the work they do. Four in five Gull trips sail the open sea, where both lines struggle."]
}
const lessons = {
  bars: "Compare bars", shares: "Read a stack", "mix-lines": "Read a weighted average line"
}
const visits = ["First look", "Second look", "Revisit", "Decision"]
const twist = result => result.suggestions.find(s => s.id === "reversal")
const key = claims.find(c => c.id === "reversal").key
// Preview another literacy state with the same planner. Practice is optional
// and has its own effort allowance, independent of the current recommendation.
const practicePlans = recommend(long, [["bars", "shares"], ["mix-lines"]].map(skills => ({
  weights: { reversal: 10 }, skills, budget: 3
}))).history.map(entry => entry.best.plan.views)

function Logbook({ data, change, selected }) {
  return <details className="fry-book">
    <summary>Open the October logbook · 300 crossings · fictional data</summary>
    <p>Each boat worked both routes. Roll the same counts into four wide rows or split them into eight long ones. Each switch runs the recommendation again.</p>
    <div className="fry-switch">
      {[long, wide].map((form, i) => <button key={i} aria-pressed={form === data} onClick={() => change(form)}>
        {i ? "Wide · 4 boats" : "Long · 8 rows"}
      </button>)}
    </div>
    <div className="fry-scroll" tabIndex={0} role="region" aria-label="October logbook">
      <table>
        <caption>Counts in each pair show on-time arrivals followed by all trips.</caption>
        <thead><tr>{(data === wide ? ["Boat", "Line", "Sea on time", "Sea trips", "Port on time", "Port trips"] :
          ["Boat / route", "Line", "On time", "Trips"]).map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.boat ?? row.tripSet} data-selected={row.line === selected}>
          <th scope="row">{row.boat ?? row.tripSet}</th><td>{row.line}</td>
          {(data === wide ? [row.seaOn, row.sea, row.portOn, row.port] : [row.onTime, row.trips]).map((n, i) => <td key={i}>{n}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p>For Gull, 48 on time at sea plus 19 in port gives 67 out of 100. For Tern, 20 plus 136 gives 156 out of 200. A simple average of the two route percentages would give each route equal weight.</p>
  </details>
}

function History({ person, step, go, current }) {
  return <section className="fry-history">
    <h2>When is the twist worth seeing?</h2>
    <p>Each column shows a visit to the October logbook. The bar shows the score for explaining the reversal. The label below it tells you which question the reader should explore first. Choose a visit to try its settings.</p>
    <div className="fry-scroll">
      <DataTable className="fry-matrix" caption="Explaining the reversal by reader and visit"
        data={readers.map((reader, i) => ({ name: reader.name, i, history: journeys[i].history.map((entry, j) =>
          person === i && step === j ? current : entry) }))}
        rowKey={row => row.name}
        columns={[
          { label: "Reader", value: row => row.name, summary: false },
          ...visits.map((visit, j) => ({
            label: visit,
            value: row => {
              const { score, plan } = twist(row.history[j])
              return plan ? score : null
            },
            render: row => {
              const entry = row.history[j]
              const { score, plan } = twist(entry)
              return <button aria-pressed={person === row.i && step === j} onClick={() => go(row.i, j)}>
                <span className="fry-hidden">{row.name}, visit {j+1}. Reversal {plan ? "score" : "unavailable"} </span>
                {plan ? <TableBar value={score} max={100} /> : "–"}
                <span><span className="fry-hidden"> Best choice, </span>{entry.best ? names[entry.best.id] : "Pass"}</span>
              </button>
            }
          }))
        ]} />
    </div>
    <p>Mira’s score for the reversal rises when she needs to explain two competing claims. Her new skill saves a chart-reading step. Once she knows the result, another question takes priority.</p>
    <p>A dash means the reader has no usable combination. Zero means the effort uses up the value. Sol reads the lines from the start. Dev needs the late-trip counts even when the reversal is interesting.</p>
  </section>
}

function TurningPoint({ data, config, update, name }) {
  const base = config.skills.filter(s => s !== "mix-lines")
  const alternatives = [base, [...base, "mix-lines"]].map(skills => ({ ...config, skills }))
  const [before, after] = recommend(data, alternatives).history.map(entry => twist(entry).minimumPriority)
  const opens = after !== null && (before === null || after < before)
  const trial = alternatives.map(visit => ({
    ...visit, weights: { ...visit.weights, reversal: opens ? after : config.weights.reversal }
  }))
  const rankings = recommend(data, trial).history
  function simulate(i) {
    update(trial[i])
  }
  return <section className="fry-turn">
    <h2>Can learning change the question?</h2>
    <p>Keep {name}’s other priorities fixed. How high must the reversal rank on a scale of 0 to 10 before it’s worth explaining first?</p>
    {opens ? <p>Try priority <strong>{after}</strong> for both readings. Learning the line changes which finding wins. The numbers in the logbook never move.</p> :
      <p>At this visit the extra skill alone can’t lower the threshold. Try Mira’s second look for a case where it can.</p>}
    <div className="fry-pair">
      {rankings.map(({ best }, i) => {
        const cutoff = i ? after : before
        return <button key={i} aria-pressed={config.skills.includes("mix-lines") === Boolean(i) && trial[i].weights.reversal === config.weights.reversal} onClick={() => simulate(i)}>
          <span>{i ? "With the line skill" : "Without the line skill"}</span>
          <strong>{cutoff === null ? "Out of reach" : "Needs " + cutoff + " out of 10"}</strong>
          <span>At {trial[i].weights.reversal} · {best ? names[best.id] + " wins with " + best.score : "Keep the table"}</span>
        </button>
      })}
    </div>
    <p role="status">{name} {config.skills.includes("mix-lines") ? "can now use the line chart. It can explain the route mix in one view." : "uses separate charts to compare the routes and the trip mix."} Reversal priority is {config.weights.reversal} out of 10. The recommendation above reflects this visit only.</p>
  </section>
}

function Recommendation({ result, reader, visit }) {
  const { best, suggestions } = result
  return <aside className="fry-current" aria-label="Current ferry recommendation">
    <div aria-live="polite">
      <small>{reader} · {visit}</small>
      <strong>{best ? names[best.id] + " · " + best.score + " points" : "Keep the logbook"}</strong>
      <span>{best ? findings[best.id][0] : "No positive scores"}</span>
    </div>
    <div className="fry-scores">
      {suggestions.map(s => <div key={s.id} data-leading={best?.id === s.id}>
        <span>{names[s.id]}</span>
        {s.plan ? <TableBar value={s.score} max={100} /> : "Unavailable"}
      </div>)}
    </div>
  </aside>
}

function Controls({ config, update, reset, result, name }) {
  const reversal = twist(result)
  return <section className="fry-controls" tabIndex={-1} aria-label="Edit the recommendation">
    <h2>Change the recommendation</h2>
    <p>Edit {name}’s current visit. Try keeping all the priorities fixed and turning one skill on and off. Choosing another stop restores the story.</p>
    <div className="fry-inputs">
      <fieldset><legend>Priority from 0 to 10</legend>
        {claims.map(({ id }) => <label key={id}>{names[id]}
          <input type="range" min="0" max="10" value={config.weights[id]} aria-label={names[id] + " priority"}
            onChange={e => update({ weights: { ...config.weights, [id]: Number(e.target.value) } })} />
          <strong>{config.weights[id]}</strong>
        </label>)}
      </fieldset>
      <fieldset><legend>What {name} can bring</legend>
        {Object.entries(lessons).map(([s, label]) => <label key={s}>
          <input type="checkbox" checked={config.skills.includes(s)}
            onChange={e => update({ skills: e.target.checked ? [...config.skills, s] : config.skills.filter(k => k !== s) })} />
          {label}
        </label>)}
        <label><input type="checkbox" checked={reversal.familiar}
          onChange={e => update({ known: e.target.checked ? [...config.known, key] : config.known.filter(k => k !== key) })} />
          Already knows the reversal</label>
        <label>Effort limit <input type="range" min="0" max="3" value={config.budget}
          aria-label="Effort limit" onChange={e => update({ budget: Number(e.target.value) })} />
          <strong>{config.budget}</strong></label>
      </fieldset>
    </div>
    <p>The strength of the reversal is its smallest lead, 10 points. Multiply strength by priority. A remembered finding keeps a quarter of that value, rounded down. Subtract 10 for each unit of effort. A bar or stack view costs one unit and the line chart costs two.</p>
    <div className="fry-scroll" tabIndex={0} role="region" aria-label="Recommendation scores">
      <table>
        <caption>Each row gets its cheapest complete explanation.</caption>
        <thead><tr>{["Question", "Strength", "Priority", "Known", "Value", "Effort cost", "Score"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{result.suggestions.map(s => <tr key={s.id} data-selected={result.best?.id === s.id}>
          <th scope="row">{names[s.id]}</th>
          <td>{claims.find(c => c.id === s.id).strength}</td><td>{s.weight}</td><td>{s.familiar ? "Yes" : "No"}</td>
          <td>{s.value}</td><td>{s.plan ? s.plan.cost * 10 : "Unavailable"}</td><td>{s.score}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p role="status">{result.best ? `First choice for ${name} · ${names[result.best.id]} · ${result.best.score} points` : "No positive score. Keep the logbook."}</p>
    <div className="fry-switch">
      <button onClick={reset}>Reset visit</button>
      <button onClick={returnToChart}>See the result ↑</button>
    </div>
  </section>
}

function returnToChart() { focusRegion(".fry-story") }

function focusRegion(selector) {
  const region = document.querySelector(selector)
  region.focus({ preventScroll: true })
  region.scrollIntoView({ block: "start" })
}

function Scale({ share, setShare }) {
  return <div className="fry-scale">
    <label>Give both lines <strong>{share}% port trips</strong>
      <input aria-label="Port share for both lines" type="range" min="0" max="100" step="5" value={share}
        onChange={e => setShare(Number(e.target.value))} />
    </label>
    <div aria-live="polite">
      {groups.map(g => <strong key={g.name} className={"fry-" + g.name}>{g.name} {atMix(g, share)}%</strong>)}
    </div>
  </div>
}

function Lesson({ answer, setAnswer, learned, show, learn }) {
  return <>
    <p>Gull leads on both routes. Tern’s diamond sits higher overall because Tern sails more often in port.</p>
    <p>Read the ends of each line as the two route rates. The filled mark between them is the actual result. Its position from left to right gives the port share.</p>
    <p>Move the rings together. Holding the route rates fixed, who would lead if both ran the same mix?</p>
    <div className="fry-switch">
      {["Gull", "Tern"].map(a => <button key={a} aria-pressed={a === answer} onClick={() => setAnswer(a)}>{a}</button>)}
    </div>
    <div role="status">
      {answer === "Tern" && <p>Tern’s filled diamond is higher. Compare the two rings directly above the same port share.</p>}
      {answer === "Gull" && <p>Yes. The gap stays at ten points all the way across. Only the actual trips put the two operators at different places on the horizontal axis.</p>}
    </div>
    {answer === "Gull" && !learned && <button className="fry-action" onClick={learn}>Use this skill for this visit</button>}
    <button onClick={() => show("panels")}>Unfold into three charts</button>
  </>
}

function Why({ result, showModel }) {
  const { best } = result
  const twistNow = twist(result)
  const cost = twistNow.plan?.cost
  return <div className="fry-why">
    <div>
      <strong>{best ? names[best.id] + " wins with " + best.score + " points." : "No chart earns its space."} </strong>
      {cost ? <>
        The reversal {twistNow.familiar ? "is familiar and " : ""}earns {twistNow.value} before effort.
        {cost === 2 ? " One chart" : " Three charts"} cost{cost === 2 ? "s" : ""} {10 * cost}, leaving {twistNow.score}.
      </> : <>The reversal needs more chart skills or a higher effort limit.</>}
    </div>
    <button onClick={showModel}>Edit the model ↓</button>
  </div>
}

function Reading({ result, selected, pick, config, update, visit, reader, state, show }) {
  const [share, setShare] = useState(50)
  const [answer, setAnswer] = useState(null)
  const { best } = result
  const learned = config.skills.includes("mix-lines")
  const selectedLine = groups.find(g => g.name === selected)
  const id = best?.id
  const views = state === "lines" ? practicePlans[1] : state === "panels" ? practicePlans[0] : best?.plan.views
  const lines = views?.[0] === "mix-lines"
  const panels = views?.length === 3
  const bridge = twist(result).bridge
  function practice(mode) {
    show(mode)
    returnToChart()
  }
  return <div className="fry-reading">
    <figure>
      <div className="fry-heading" aria-live="polite">
        <small>{state ? "Practice" : "Recommendation"} · {views ? views.length + (views.length > 1 ? " linked charts" : " chart") : "Table"}</small>
        <h2>{state ? findings.reversal[0] : id ? findings[id][0] : "Stay with the logbook"}</h2>
      </div>
      {views ? <FerryChart views={views} share={share} selected={selected} pick={pick} /> :
        <p>No complete view earns its space at these settings. Read the counts below or adjust the effort limit.</p>}
      {lines && <Scale share={share} setShare={setShare} />}
      <figcaption>
        {selectedLine ? <span>{selectedLine.name} · {rate(selectedLine)}% on time · {port(selectedLine)}% of trips in port · {selectedLine.exceptions} late</span>
          : <span>Hover or focus a mark to follow the same trips. Select to keep a line in view.</span>}
        {selected && <button onClick={() => pick(null)}>Clear</button>}
      </figcaption>
    </figure>
    <div className="fry-copy">
      <small>{reader.name} · {reader.role}</small>
      <blockquote>“{visit.story}”</blockquote>
      <p className="fry-skills">{config.skills.map(s => lessons[s]).join(" · ") || "No chart skills selected"}</p>
      {lines ? <Lesson answer={answer} setAnswer={setAnswer} learned={learned} show={practice}
        learn={() => { update({ skills: [...config.skills, "mix-lines"] }); returnToChart() }} /> : <>
        <p>{panels ? findings.reversal[1] : id && findings[id][1]}</p>
        {panels && <p>Read the fleet in rows of twenty. Gull has four port trips in each row. Tern has sixteen. The hollow hulls count late arrivals. The trips are grouped by outcome, so their order says nothing about when they sailed.</p>}
        {panels && bridge && <p>Reading a weighted average line brings the same three clues together. It costs {bridge.cost} units of effort instead of three.</p>}
        {state && !bridge && !learned && <p>Practice uses a separate allowance so you can explore beyond this visit’s limit.</p>}
        <button className="fry-action" onClick={() => practice(panels ? "lines" : "panels")}>
          {panels ? "Try it in one chart →" : "Investigate the reversal →"}
        </button>
      </>}
      {state && <button onClick={() => practice(null)}>Back to the recommendation</button>}
    </div>
  </div>
}

export default function Ferries() {
  const [person, setPerson] = useState(0)
  const [step, setStep] = useState(1)
  const [data, setData] = useState(long)
  const [selected, pick] = useState(null)
  const [state, show] = useState(null)
  const [edits, setEdits] = useState({})
  const reader = readers[person]
  const config = { ...journeys[person].visits[step], ...edits }
  const result = recommend(data, [config]).history[0]
  function update(patch) { show(null); setEdits({ ...edits, ...patch }) }
  function reset() { show(null); setEdits({}) }
  function go(i, j, focus = false) {
    setPerson(i)
    setStep(j)
    reset()
    if (focus) returnToChart()
  }
  return <article className="ferry">
    <div className="hb-crumb"><Link to="/catalog/examples">Examples</Link><span>/</span>03 · An October crossing</div>
    <header>
      <div>
        <h1>The ferry <em>paradox</em></h1>
        <p>Two ferry lines each claim the best on-time record. Gull leads on both routes, yet Tern has a better overall rate. Explore the schedules to find out why.</p>
      </div>
      <FerryArt />
    </header>
    <section className="fry-story" tabIndex={-1} aria-label="Explore the ferry log">
      <div className="fry-people">
        {readers.map((r, i) => <button key={r.name} aria-pressed={person === i} onClick={() => go(i, step)}>
          <strong>{r.name}</strong> <span>{r.role}</span>
        </button>)}
      </div>
      <div className="fry-visits">
        {visits.map((v, i) => <button key={v} aria-pressed={step === i} onClick={() => go(person, i)}>
          <span>0{i+1}</span> {v}
        </button>)}
      </div>
      <Reading key={person + "-" + step} {...{ result, selected, pick, config, update, reader, state, show }} visit={reader.visits[step]} />
      <Why result={result} showModel={() => focusRegion(".fry-controls")} />
    </section>
    <Recommendation result={result} reader={reader.name} visit={visits[step]} />
    <Logbook {...{ data, selected }} change={setData} />
    <History {...{ person, step, go }} current={result} />
    <TurningPoint {...{ data, config, update }} name={reader.name} />
    <Controls {...{ config, update, reset, result }} name={reader.name} />
    <section className="fry-end">
      <h2>What survives the crossing?</h2>
      <p>Imagine putting one ring on each line, directly above the same spot. Gull is higher at both ends. Each step toward port replaces a little of one lead with a little of the other. Every shared mix preserves a lead. The October averages reverse the order because the companies run different proportions of trips in port.</p>
      <p>Lean checks that argument for every possible whole-count mix. It also checks whether a proposed explanation covers every clue at the lowest available cost. A new chart can enter the catalog and face the same test.</p>
      <p>The priorities, costs and discount for prior knowledge are design choices. Readers decide what they have learned. October’s rates alone can’t predict how an operator would perform if it changed routes.</p>
      <p><Link to="/v4/reference/insights">Use the model with another table</Link> · <Link to="/v4/reference/visual-literacy">Design principles</Link></p>
    </section>
  </article>
}
