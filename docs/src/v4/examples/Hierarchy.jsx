import React, { useState } from "react"
import { Link } from "../routing.jsx"
import OrchardArt from "../OrchardArt.jsx"
import OrchardChart from "./OrchardChart.jsx"
import {
  arrows, compare, families, firstMap, friday, fruitOf, grouped, guide, leaves, mapFor,
  monday, moved, notes, palette, rank, signed, stacks
} from "./orchard.js"
import "./hierarchy.css"

const stages = [
  {
    mode: "rank", title: "One variety leads", action: "Rank",
    marks: rank,
    copy: "Gala apples take 16 of the 100 crates. Suncrest peaches come second with 14. Can you spot the three pear varieties?",
    hint: "Follow the pale outline around Bosc, or pick another variety. Now group the bars by fruit."
  },
  {
    mode: "group", title: "Three bars belong together", action: "Group",
    marks: grouped,
    copy: "Bosc, Anjou and Comice are all pears. Together they need 32 crates. The two apples need 25. The biggest variety and the biggest family are different.",
    hint: "Slide each family’s bars end to end. We’ll shrink the scale so the longest stack fits."
  },
  {
    mode: "stack", title: "A bar can have children", action: "Stack",
    marks: [...stacks, ...notes],
    copy: "Read across a bar for the family total. Read its pieces for the varieties. Each little arrow compares this Monday’s total with last Monday’s.",
    hint: "Plums have the smallest stack. What happens if growth is the question?"
  },
  {
    mode: "nest", title: "The market becomes a map", action: "Nest",
    marks: firstMap,
    copy: "Make the whole rectangle the market. Give each family its share of the area, then divide that space among its varieties. That’s a treemap.",
    hint: "Bosc still has 13 crates. It fills 13% of the market and about 41% of the pear section."
  }
]
const growth = {
  mode: "arrows", title: "Now the arrows are the chart", marks: [...arrows, guide],
  copy: "Plums went from 13 crates to 19. The same purple arrow now has room to show all six extra crates. Left means fewer, right means more.",
  hint: "The thin line points to the winning arrow. It can tell you which fruit changed and by how much because it refers to that arrow."
}
const percent = (n, d) => Math.round(n * 100 / d) + "%"
function Record({ selected }) {
  if (!selected) return <p>Pick a variety or an arrow to follow its reading.</p>
  const m = monday.get(selected)
  const family = fruitOf(m)
  const total = monday.get(family.id).value
  return m.kind === "reading" ? <p>
    <strong>{m.label} · {m.value} crates</strong> {percent(m.value, total)} of {family.label.toLowerCase()} and {percent(m.value, monday.get("market").value)} of the market.
  </p> : <p>
    <strong>{m.label} · {signed(m.value)} crates</strong> {family.lastWeek} last Monday → {total} this Monday.
  </p>
}

function Lesson() {
  const [step, setStep] = useState(0)
  const [showChange, setShowChange] = useState(false)
  const [pin, setPin] = useState("bosc")
  const [change, setChange] = useState("change-plums")
  const stage = showChange ? growth : stages[step]
  const selected = showChange ? change : pin
  function move(i) {
    setShowChange(false)
    setStep(i)
  }
  function pick(id) {
    if (leaves.has(id)) setPin(id)
    else {
      setChange(id)
      setShowChange(true)
    }
  }
  return <section aria-label="From bars to a treemap" className="orch-lesson">
    <div className="orch-tabs" role="group" aria-label="Choose a transformation">
      {stages.map(({ action }, i) =>
        <button key={action} aria-pressed={step === i} onClick={() => move(i)}>
          <span>0{i + 1}</span> {action}
        </button>
      )}
    </div>
    <div className="orch-body">
      <figure>
        <OrchardChart mode={stage.mode} marks={stage.marks} title={stage.title} selected={selected} pick={pick} />
        <figcaption aria-live="polite" aria-atomic="true">
          <Record selected={selected} />
        </figcaption>
      </figure>
      <div className="orch-copy">
        <div role="status" aria-atomic="true">
          <div className="orch-kicker">{showChange ? "Growth in crates" : "Monday · 100 crates"}</div>
          <h2>{stage.title}</h2>
          <p>{stage.copy}</p>
          <p>{stage.hint}</p>
        </div>
        {step === 2 && <button className="orch-promote" onClick={() => setShowChange(!showChange)}>
          {showChange ? "Put the arrows back" : "Make the arrows the chart"}
        </button>}
        <div className="orch-next">
          <button disabled={step === 0} onClick={() => move(step - 1)}>Back</button>
          <button onClick={() => move((step + 1) % stages.length)}>
            {step === 3 ? "Start over" : stages[step + 1].action + " the bars →"}
          </button>
        </div>
      </div>
    </div>
  </section>
}

function Question() {
  const [picked, setPicked] = useState(null)
  const shares = families.map(f => {
    const m = monday.get(f.id)
    const top = m.subjects.map(id => monday.get(id)).reduce((a, b) => a.value >= b.value ? a : b)
    return { id: f.id, label: f.label, total: m.value, top, share: top.value / m.value }
  })
  const winner = shares.reduce((a, b) => a.share > b.share ? a : b)
  return <section className="orch-quiz" aria-labelledby="dependence">
    <div className="orch-kicker">A different decision</div>
    <h2 id="dependence">Which fruit depends most on a single variety?</h2>
    <p>Each family loses its largest shipment. Which would lose the biggest fraction of its own crates? Look for the piece that takes up the most of its parent.</p>
    <div className="orch-answers">
      {shares.map(f => <button key={f.id} aria-pressed={picked === f.id} onClick={() => setPicked(f.id)}>
        <i style={{ background: palette[f.id][0] }} />{f.label}
      </button>)}
    </div>
    <div role="status" aria-atomic="true">
      {picked && <>
        <p><strong>{picked === winner.id ? "Yes. " : "Look at the apples. "}{winner.top.label} accounts for {percent(winner.top.value, winner.total)} of the apples.</strong> If the market can arrange one backup supplier to protect the most exposed family, start there.</p>
        <ul>{shares.map(f => <li key={f.id}>{f.top.label} · {f.top.value} of {f.total} · <b>{percent(f.top.value, f.total)}</b></li>)}</ul>
      </>}
    </div>
  </section>
}

const aspect = r => Number(r.numerator) / Number(r.denominator)
const results = [0, 300].map(allowance => {
  const decision = compare(allowance)
  return { ...decision, marks: mapFor(friday, decision.plan) }
})
const cost = (aspect(results[0].priorAspect) / aspect(results[0].freshAspect) - 1) * 100
function Revisit() {
  const [allowance, setAllowance] = useState(0)
  const [found, setFound] = useState(null)
  const [inspected, setInspected] = useState(null)
  function inspect(id, isFriday) {
    setInspected(id)
    setFound(isFriday ? id : null)
  }
  const { retained } = compare(allowance)
  const result = results[Number(retained)]
  const distance = moved[retained ? "kept" : "fresh"]
  const message = found === "bosc" ? "You found Bosc. Its 13 crates never changed."
    : found ? "That’s " + monday.get(found).label + ". Try the pear section." : "Find Bosc in Friday’s delivery."
  return <section className="orch-revisit" aria-labelledby="delivery">
    <div className="orch-prose">
      <div className="orch-kicker">A return visit</div>
      <h2 id="delivery">One more crate changes the map</h2>
      <p>On Friday, one extra crate of Gala arrives. The layout engine looks for the arrangement with the least stretched fruit sections. It finds a slightly better one by turning the rows into columns. Two whole families trade places.</p>
      <p>Find Bosc on Monday, then pick it on Friday. Try preserving Monday’s arrangement and look again.</p>
    </div>
    <div className="orch-switch" role="group" aria-label="Friday layout">
      <button aria-pressed={!retained} onClick={() => { setAllowance(0); inspect(null, false) }}>Optimize shapes</button>
      <button aria-pressed={retained} onClick={() => { setAllowance(300); inspect(null, false) }}>Keep familiar places</button>
    </div>
    <div className="orch-maps">
      <figure>
        <figcaption>Monday <span>100 crates</span></figcaption>
        <OrchardChart mode="nest" marks={firstMap} title="Monday market" selected={inspected ?? "bosc"} pick={id => inspect(id, false)} />
      </figure>
      <figure>
        <figcaption>Friday <span>101 crates</span></figcaption>
        <OrchardChart mode="nest" marks={result.marks} title="Friday market" selected={inspected} pick={id => inspect(id, true)} />
      </figure>
    </div>
    <p className="orch-feedback" role="status">{message}</p>
    <div className="orch-policy">
      <div>
        <label htmlFor="allowance">Extra stretch allowed <b>{(allowance / 100).toFixed(2)}%</b></label>
        <input type="range" id="allowance" min="0" max="500" step="1" value={allowance}
          aria-valuetext={(allowance / 100).toFixed(2) + " percent"}
          onChange={event => setAllowance(Number(event.target.value))} />
        <p>Try 2.33%, then 2.34%. Use the arrow keys for small steps.</p>
      </div>
      <div role="status" aria-atomic="true">
        <strong>{retained ? "Monday’s cuts still fit" : "New cuts required"}</strong>
        <p>Farthest move · <b>{distance.maxDisplacement.toFixed(1)}</b> units</p>
        <p>Most stretched family · <b>{aspect(retained ? result.priorAspect : result.freshAspect).toFixed(3)}</b> to 1</p>
      </div>
    </div>
    <div className="orch-prose">
      <p>Allowing about {cost.toFixed(2)}% more stretch brings the largest move down from {moved.fresh.maxDisplacement.toFixed(1)} to {moved.kept.maxDisplacement.toFixed(1)} units in a 600 × 400 drawing. Both maps give every variety its new share. Most of the jumping came from a design choice.</p>
      <p>We measure movement between the centers of the nine variety rectangles. Stretch compares the long side with the short side of each of the four family rectangles. The best score is for the ordered rows and columns the solver considers. The slider expresses how much extra stretch you’ll accept to keep the old cuts.</p>
    </div>
  </section>
}

export default function Hierarchy() {
  return <article className="orchard">
    <div className="hb-crumb"><Link to="/catalog/examples">Examples</Link><span>/</span>02 · A market in September</div>
    <header>
      <div>
        <h1>Learning to see <em>a hierarchy</em></h1>
        <p>A fictional fruit market needs cold storage. Which fruit needs the most room? Start with nine familiar bars. Let the labels and the shapes teach you the next chart.</p>
      </div>
      <OrchardArt />
    </header>
    <Lesson />
    <details className="orch-source">
      <summary>Read the market ledger</summary>
      <table>
        <caption>Crates received. Last week’s counts are available only by family.</caption>
        <thead><tr><th scope="col">Fruit and varieties</th><th scope="col">Last week</th><th scope="col">Mon</th><th scope="col">Fri</th></tr></thead>
        <tbody>{families.map(f => <tr key={f.id}>
          <th scope="row">{f.label} <span>{f.varieties.map(v => v.label + " " + v.crates + (v.crates !== friday.get(v.id).value ? " → " + friday.get(v.id).value + " Friday" : "")).join(", ")}</span></th>
          <td>{f.lastWeek}</td><td>{monday.get(f.id).value}</td><td>{friday.get(f.id).value}</td>
        </tr>)}</tbody>
      </table>
    </details>
    <Question />
    <Revisit />
    <section className="orch-prose orch-end">
      <div className="orch-kicker">How Semiotic 4 does it</div>
      <h2>The shape can change jobs</h2>
      <p>The market is the root. A fruit is a parent and each variety is a child. A stacked bar divides a length by weight. This treemap repeats that operation inside rectangles, dividing an area by weight. Bosc takes 13 out of 32 parts of the pears, which take 32 out of 100 parts of the market. Multiply the shares and you get 13 out of 100 again.</p>
      <p>An arrow can call attention to a change or carry that change as the main chart. Even the line pointing to the arrow can refer back to the same observations. The role belongs to the view. The evidence belongs to the mark.</p>
      <p>Lean checks the arithmetic of repeated cuts, the rule for retaining an arrangement and the preservation of evidence in the model. The question of how much a reader remembers belongs to readers. Try this with someone who has never read a treemap and ask them to show you what changed.</p>
      <nav aria-label="Continue exploring">
        <Link to="/v4/reference/visual-literacy">Design principles and code</Link>
        <Link to="/v4/reference/temporal-stability">Measuring movement</Link>
        <Link to="/v4/examples/chart-choice">What’s a question worth?</Link>
      </nav>
    </section>
  </article>
}
