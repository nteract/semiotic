import React, { useEffect, useMemo, useRef, useState } from "react"
import { assignment, lesson, lessonMs, modes, skills, unsure } from "../../../experiments/semiotic-4/examples/reader-study.mjs"
import StudyChart from "./StudyChart.jsx"
import "./reader-study.css"

function download(session) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(session, null, 2)], { type: "application/json" }))
  const link = document.createElement("a")
  link.href = url
  link.download = [session.study, session.slot, session.visit].join("-") + ".json"
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Prompt({ task, record, reduced }) {
  const [start, ready] = useState(null)
  const [paused, pause] = useState(reduced)
  const playback = useRef(0)
  const [choice, choose] = useState(null)
  const heading = useRef(null)
  useEffect(() => {
    if (start === null) return
    heading.current.focus()
    if (task.arm) {
      const timer = setTimeout(() => record(null), lessonMs)
      return () => clearTimeout(timer)
    }
  }, [start, task, record])
  function submit(event) {
    event.preventDefault()
    const { answer, time, played, stopped } = choice
    const confidence = Number(new FormData(event.currentTarget).get("confidence"))
    record({ id: task.id, answer, confidence, ms: time,
      ...(task.playback && { playedMs: played, paused: stopped }) })
  }
  const select = answer => {
    choose({ answer, time: Math.round(performance.now() - start), played: playback.current, stopped: paused })
  }
  const learning = task.arm
  return <div className="study-prompt">
    {start === null && <p role="status">Preparing the reading…</p>}
    <div hidden={start === null}>
      <h2 ref={heading} tabIndex={-1}>{learning ? "Explore these shipments for 30 seconds" : task.prompt}</h2>
      {learning === "analogy" && <p>Think of each stacked bar as a destination. A bar segment becomes a ribbon arriving from one origin. Compare its thickness to read the number of crates. Vertical order tells you nothing about shipping time.</p>}
      {learning === "direct" && <p>Read origins on the left and destinations on the right. Each ribbon carries one shipment between them. Compare its thickness to read the number of crates. Vertical order tells you nothing about shipping time.</p>}
      {task.playback && <button type="button" onClick={() => pause(!paused)} disabled={!!choice}>{paused ? "Play" : "Pause"}</button>}
    </div>
    <div style={{ visibility: start === null ? "hidden" : "visible" }}>
      <StudyChart played={playback} task={task} onReady={ready} paused={paused || !!choice} />
    </div>
    {!learning && start !== null && <form onSubmit={submit}>
      {!choice ? <>
        <fieldset><legend>Choose your first answer</legend>
          {[...task.choices, unsure].map(answer => <button type="button" key={answer} onClick={() => select(answer)}>{answer}</button>)}
        </fieldset>
        {task.optional && <button type="button" onClick={() => record({ id: task.id, skipped: true })}>Skip extra question</button>}
      </> : <>
        <p>You chose <strong>{choice.answer}</strong>.</p>
        <fieldset><legend>How confident are you? 1 is guessing and 5 is certain.</legend>
          {[1,2,3,4,5].map(n => <label key={n}><input type="radio" value={n} name="confidence" required /> {n}</label>)}
        </fieldset>
        <button type="submit">Continue</button>
      </>}
    </form>}
  </div>
}

function Session({ tasks, ...info }) {
  const [profile, enroll] = useState(null)
  const [answers, save] = useState([])
  const [teach, showLesson] = useState(info.study === "teaching" && info.visit === "first")
  const [cleared, clear] = useState(false)
  const demo = useMemo(() => ({ flow: lesson, arm: info.arm }), [info.arm])
  const task = teach ? demo : tasks[answers.length]
  function begin(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    enroll({ skill: form.get("skill"), mode: form.get("mode"), reduced: matchMedia("(prefers-reduced-motion: reduce)").matches })
  }
  function record(answer) {
    if (teach) showLesson(false)
    else save([...answers, answer])
  }
  if (cleared) return <p role="status">Session cleared. You can close this page.</p>
  return <section className="reader-study" aria-label="Reading session">
    <h1>Reading session</h1>
    {!profile ? <form onSubmit={begin}>
      <p>Use the charts or their tables. Choose “{unsure}” if a question cannot be answered. Your first choice is final. No scores appear here.</p>
      {info.study === "motion" && <p>Some readings play in a loop. You may pause them at any time. Reduced motion starts paused.</p>}
      <p>This page holds your answers, confidence, response times, playback and reading preferences in memory. It sends no responses. At the end you can save a file for the facilitator. Stop and clear at any point.</p>
      <label>Experience with these charts <select name="skill" required defaultValue=""><option value="">Choose one</option>{skills.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>How will you read? <select name="mode" required defaultValue=""><option value="">Choose one</option>{modes.map(m => <option key={m}>{m}</option>)}</select></label>
      <label><input type="checkbox" required /> I agree to take part.</label>
      <button type="submit">Begin session</button>
    </form> : <>
      {task ? <>
        {!teach && <p>Reading {answers.length + 1} of {tasks.length}</p>}
        <Prompt key={task.id ?? "lesson"} task={task} reduced={profile.reduced} record={record} />
      </> : <>
        <p role="status">Session complete. Save the file only if you want to share your responses.</p>
        <button type="button" onClick={() => download({ ...info, ...profile, answers })}>Save responses</button>
      </>}
      <button type="button" onClick={() => { save([]); enroll(null); clear(true) }}>Stop and clear</button>
    </>}
  </section>
}

export default function ReaderStudy({ search }) {
  const params = new URLSearchParams(search)
  const slot = params.get("slot")
  try {
    return <Session {...assignment(params.get("study"), /^\d{1,6}$/.test(slot) ? Number(slot) : NaN, params.get("visit") ?? "first")} />
  } catch (error) {
    return <p role="alert">{error.message}</p>
  }
}
