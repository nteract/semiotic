import React, { useEffect, useRef } from "react"
import { createTooltip } from "../../../experiments/semiotic-4/packages/static-host/dist/core/tooltip.js"
import { studies } from "../../../experiments/semiotic-4/examples/metaphor-atlas.mjs"
import { alternative } from "../../../experiments/semiotic-4/examples/alternative-views.mjs"

const subjects = {
  journeys: "Journeys", profiles: "Profiles", overlap: "Overlap", flows: "Flows", hierarchy: "Trees",
  window: "Streams", distribution: "Distributions", geo: "Maps", network: "Networks", mechanism: "Landings"
}
const labels = {
  paired: "Two partial views suffice",
  missing: "Still missing information",
  single: "Every view suffices alone"
}

// For a recovered question open the exact pair found by the planner.
// For a missing answer, show partial views first. If only one partial
// view exists, compare it to one that can answer the question.
const shelves = studies.map((study, index) => Object.keys(study.labels).map(goal => {
  const result = alternative(study, goal)
  const kind = result?.best ? "paired" : result ? "missing" : "single"
  const views = result?.best?.views ?? []
  const names = views.length ? views : result?.partial.slice(0, 2) ?? []
  const pair = names.map(label => study.charts.findIndex(c => c.label === label))
  for (const [i, chart] of study.charts.entries()) {
    if (pair.length === 2) break
    if (!chart.feature && !pair.includes(i)) pair.push(i)
  }
  const title = study.labels[goal] + " · " + (views.length ? views.join(" + ") : labels[kind])
  return { index, goal, kind, pair, title, result }
}))
export function shelfResult(index, goal) {
  return shelves[index].find(q => q.goal === goal).result
}

const questions = shelves.flat()
const totals = Object.keys(labels).map(kind => [kind, questions.filter(q => q.kind === kind).length])

function Spine({ kind }) {
  return <svg viewBox="0 0 24 42" aria-hidden="true" className={"ma-" + kind}>
    <rect x="1" y="1" width="22" height="40" rx="2" fill="currentColor" />
    <g fill="none" stroke="#fffcf0" strokeWidth="1.65">
      <path d="M5 7h14M5 34h14" />
      {kind === "paired" ? <><circle cx="9" cy="20" r="5" /><circle cx="15" cy="20" r="5" /></> :
        kind === "single" ? <path d="M6 20l4 4 8-9" /> : <path d="M6 20h12" />}
    </g>
  </svg>
}

export default function QuestionShelf({ index, goal, open }) {
  const plot = useRef(null)
  const tip = useRef(null)
  useEffect(() => {
    const host = plot.current
    const owner = createTooltip(host, { idPrefix: "atlas-", plain: "background:#132f40;color:white;padding:8px 12px;border-radius:5px;font-size:15px;z-index:2;" })
    tip.current = owner
    host.append(owner.element)
    const observer = new ResizeObserver(owner.hide)
    observer.observe(host)
    return () => { observer.disconnect(); owner.dispose(); tip.current = null }
  }, [])
  function show(event) {
    const mark = event.currentTarget
    tip.current.show(mark.getAttribute("aria-label"), mark.getBoundingClientRect(), undefined, mark)
  }
  function navigate(event) {
    const keys = { ArrowLeft: -1, ArrowRight: 1 }
    if (!Object.hasOwn(keys, event.key)) return
    event.preventDefault()
    const marks = [...plot.current.querySelectorAll("button")]
    const next = (marks.indexOf(event.currentTarget) + keys[event.key] + marks.length) % marks.length
    marks[next].focus()
  }
  return <section className="ma-books" aria-label="Questions across the atlas">
    <h2>When do two partial views make a whole?</h2>
    <p>For each of {questions.length} questions, set aside the charts that can answer it alone. Leave out proposed features. Which answers can we recover from what’s left?</p>
    <div className="ma-key">{totals.map(([kind, n]) => <span key={kind}>
      <Spine kind={kind} /><b>{n}</b> {labels[kind]}
    </span>)}</div>
    <div className="ma-shelves" ref={plot}>
      {shelves.map(row => {
        const study = studies[row[0].index]
        return <div className="ma-shelf" key={study.id}>
          <b>{subjects[study.id]}</b>
          <div role="group" aria-label={subjects[study.id]}>
            {row.map(q => {
              const chosen = index === q.index && q.goal === goal
              return <button key={q.goal} data-question={q.goal} aria-label={q.title} aria-pressed={chosen}
                tabIndex={chosen ? 0 : -1} onPointerEnter={show} onFocus={show} onKeyDown={navigate}
                onPointerLeave={() => tip.current.hide()} onBlur={() => tip.current.hide()}
                onClick={() => { tip.current.hide(); open(q) }}>
                <Spine kind={q.kind} />
              </button>
            })}
          </div>
        </div>
      })}
    </div>
    <p>Each book is one question. Select one to try its comparison below. Use the left and right arrows to browse the shelf.</p>
  </section>
}
