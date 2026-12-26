import React, { useRef, useState } from "react"
import { Link } from "../routing.jsx"
import ChartPreview from "../ChartPreview.jsx"
import { TableBar } from "@semiotic-experiment/scatter-react/presentation"
import ChoiceNetwork from "./ChoiceNetwork.jsx"
import { best, budgets, charts, days, goals, names, pairs, points, request, scores, tasks } from "./choice.js"
import "./choice.css"

const plots = {
  histogram: {
    data: days, xField: "rides", idField: "id", x: { start: 50, step: 50, bins: 5 },
    title: "Days by trip count", axes: { x: { label: "Trips" }, y: { label: "Days" } }, capacity: days.length
  }
}
for (const chart of ["scatter", "connected-scatterplot", "line"]) {
  const line = chart === "line"
  plots[chart] = {
    data: days.map(d => ({ id: d.id, x: line ? d.day : d.temperature, y: d.rides })),
    animation: false,
    title: line ? "Daily bike trips" : "Temperature and bike trips",
    axes: { x: { label: line ? "Day" : "Temperature (°C)" }, y: { label: "Trips" } },
    ...(chart !== "connected-scatterplot" && { seriesLabel: "Days" })
  }
}
const findings = {
  line: "Trips rise from 104 to 265. Day 10 interrupts the climb with just 92 trips.",
  "connected-scatterplot": "Follow the days from 12°C and 104 trips to 27°C and 265 trips. The path doubles back after Day 10. Without day labels it’s easy to read the direction backwards.",
  scatter: "Find the low dot on the right. Day 10 had 92 trips at 24°C, fewer than on the coldest day. A manager might check for a station closure.",
  histogram: "Five of the 14 days had at least 200 and fewer than 250 trips. That’s the busiest bin. The bars can’t tell us which day broke the pattern."
}
const shortHeaders = {
  "connected-scatterplot": "Path", line: "Line", scatter: "Dots", histogram: "Bins"
}
const prompts = {
  "trend,correlation": "Do you want to see how trips vary with time or temperature?",
  trend: "Do you want to follow trips over time?",
  "outlier-detection": "Are you looking for an unusual day?"
}
const short = {
  "trend,correlation": "Time or temperature",
  "outlier-detection,distribution": "Unusual days or ranges",
  "correlation,outlier-detection,distribution": "Something else",
  trend: "Trend over time",
  correlation: "Temperature",
  "outlier-detection": "Unusual days",
  distribution: "Trip count ranges"
}

function Dialogue() {
  const [showRows, setShowRows] = useState(false)
  const [budget, setBudget] = useState(2)
  const [answers, setAnswers] = useState([])
  const status = useRef(null)
  const stage = useRef(null)
  const [preview, setPreview] = useState(null)
  const history = []
  const { decision } = answers.reduce((node, answer) => {
    history.push(short[node.decision.nextQuestion[answer].join()])
    return node[answer]
  }, budgets[budget])
  const { bestNow, nextQuestion, possibleTasks, worstRegret, guaranteedRegret } = decision
  const chart = preview ?? bestNow
  const advance = path => {
    setPreview(null)
    setAnswers(path)
    status.current.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      const panel = stage.current
      if (!panel) return
      const target = panel.clientHeight > window.innerHeight * .75 ? panel.querySelector(".choice-dialogue") : panel
      target.scrollIntoView({ block: "start", behavior: "instant" })
    })
  }
  return (
    <section aria-label="Choose a bike-share chart">
      <div className="choice-stage" ref={stage}>
        <figure>
          <a href="#ask" className="choice-skip">Skip to the questions</a>
          <ChoiceNetwork decision={decision} onPreview={setPreview} />
          <figcaption>
            Thicker links show higher scores. White marks the recommendation.
            Hover, tap or focus a chart to preview it in green. Press Escape to return.
          </figcaption>
        </figure>
        <div className="choice-dialogue">
          <div id="ask" tabIndex="-1" role="group" aria-label="Question budget" className="choice-budget">
            <strong>Questions allowed</strong>
            {budgets.map((_, n) =>
              <button key={n} aria-pressed={n === budget} onClick={() => { setBudget(n); advance([]) }}>{n}</button>
            )}
          </div>
          <div tabIndex="-1" ref={status} role="status" aria-atomic="true">
            <span className="choice-kicker">{possibleTasks.length === 1 ? "Your goal" : possibleTasks.length + " possible goals"}</span>
            {possibleTasks.length === 1 && <p>{goals[possibleTasks[0]]}</p>}
            {history.length > 0 && <p className="choice-answers">Your priorities · {history.join(" → ")}</p>}
            <h2>{names[bestNow]}</h2>
            <details className="choice-score">
              <summary>How does it score?</summary>
              <p>It can fall up to <strong>{points(worstRegret / 100)}</strong> behind the leader for the goals still in play.</p>
              {nextQuestion && <p>After {decision.questions === 1 ? "one answer" : "two answers"} · at most <strong>{points(guaranteedRegret / 100)}</strong> behind.</p>}
            </details>
          </div>
          {nextQuestion ? <div className="choice-prompt">
            <p>{prompts[nextQuestion.yes.join()]}</p>
            {["yes", "no"].map(answer =>
              <button key={answer} onClick={() => advance([...answers, answer])}>
                <b>{answer === "yes" ? "Yes" : "No"}</b> {short[nextQuestion[answer].join()]}
              </button>
            )}
          </div> : <p className="choice-end">{possibleTasks.length === 1
            ? "This chart leads for your goal. Inspect the bike trips below."
            : "No questions left. Compare the other charts by hovering over their names."}</p>}
          <div className="choice-history">
            <button disabled={!answers.length} onClick={() => advance(answers.slice(0, -1))}>Back</button>
            <span>{answers.length} of {budget} answered</span>
            <button disabled={!answers.length} onClick={() => advance([])}>Restart</button>
          </div>
        </div>
      </div>
      <div className="choice-report">
        <div>
          <span className="choice-kicker">{chart !== bestNow ? "Your preview · Semiotic suggests " + names[bestNow] : "Recommended for these bike trips"}</span>
          <h2>{names[chart]}</h2>
          <p>{findings[chart]}</p>
          {chart !== bestNow && <p className="choice-note">Your answers are saved. The highlighted links show which tasks this chart supports.</p>}
        </div>
        <div className="choice-preview" data-expanded={showRows || chart === "histogram"}>
          <ChartPreview chart={chart} spec={plots[chart]} height={202} />
          {chart !== "histogram" && (
            <button aria-expanded={showRows} onClick={() => setShowRows(!showRows)}>
              {showRows ? "Hide" : "Show"} plotted values
            </button>
          )}
        </div>
      </div>
      <details className="choice-details">
        <summary>Read all 16 scores and the source observations</summary>
        <div className="choice-tables">
          <div>
            <table>
              <caption>Points out of five. Bold marks the leader.
                <span className="choice-narrow"> Path is the connected scatterplot, dots the scatterplot and bins the histogram.</span>
              </caption>
              <thead><tr><th scope="col">Goal</th>{charts.map(c =>
                <th key={c} scope="col" aria-label={names[c]}>
                  <span className="choice-wide">{names[c]}</span>
                  <span className="choice-narrow">{shortHeaders[c]}</span>
                </th>
              )}</tr></thead>
              <tbody>{tasks.map(t => <tr key={t}>
                <th scope="row">{goals[t]}</th>
                {charts.map(c => <td key={c}>{scores[c][t] === best(t) ? <strong>{scores[c][t]}</strong> : scores[c][t]}</td>)}
              </tr>)}</tbody>
            </table>
            <p>Each score rates the chart family for a task. A missing link means the rubric awards zero points. It makes no claim about what a particular person can see.</p>
          </div>
          <table>
            <caption>Daily observations</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">°C</th><th scope="col">Trips</th></tr></thead>
            <tbody>{days.map(d => <tr key={d.id}><th scope="row">{d.day}</th><td>{d.temperature}</td><td>{d.rides}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function Assignment() {
  const [swapped, setSwapped] = useState(false)
  const connected = "connected-scatterplot"
  const order = swapped ? [connected, "scatter"] : ["scatter", connected]
  const jobs = ["trend", "correlation"]
  const values = jobs.map((job, i) => scores[order[i]][job])
  const total = values[0] + values[1]
  return (
    <section className="choice-chapter" aria-labelledby="advantage">
      <span className="choice-kicker">01 / Specialization</span>
      <h2 id="advantage">How should two editors share the charts?</h2>
      <p>Imagine a different brief. Two editors already have a scatterplot and a connected scatterplot. One editor needs a trend, the other a relationship. Give each editor one chart, use each chart once and count both jobs equally.</p>
      <p>The connected scatterplot has a <strong>competitive advantage</strong> on both jobs. Joining the dots in day order earns it 3 points against 0 for trend, and 5 against 4 for the relationship. So should the editor covering temperature get the connected chart for its five-point score?</p>
      <div className="choice-assignment">
        <div role="status" aria-atomic="true">
          {jobs.map((job, i) => <div key={job} className="choice-job">
            <span>{names[job]}</span>
            <span className="choice-thread" aria-hidden="true" style={{ height: 2 + 2 * values[i] }} />
            <b>{names[order[i]]}</b>
            <strong>{values[i]}</strong>
          </div>)}
          <p><b>{total} points</b> across both jobs · {swapped ? "2 more than before" : "2 short of the better assignment"}</p>
        </div>
        <button onClick={() => setSwapped(!swapped)}>Swap assignments</button>
      </div>
      <p>Assigning the plain scatterplot to the relationship costs one point. Assigning it to the trend costs three. That difference of two points is the gain from swapping. Economists call the value of the alternative you give up <strong>opportunity cost</strong>.</p>
      <p>That’s how we’ve adapted <a href="https://www.stlouisfed.org/~/media/education/tools/pdf/ea-tools-for-teaching.pdf#page=127">comparative advantage</a> to charts. The plain scatterplot earns its place on the relationship because that’s where handing it the job costs least. If you could reuse either view freely, the tradeoff would disappear.</p>
    </section>
  )
}

function IntentExample() {
  const [goal, choose] = useState("trend")
  const leader = charts.find(c => scores[c][goal] === best(goal))
  return <section className="choice-chapter">
    <h2>Tell Semiotic what your reader wants to do</h2>
    <p>If you already know the goal, put it in the request. Choose a question to see how the intent API represents it.</p>
    <label>Reader’s question{" "}
      <select value={goal} onChange={event => choose(event.target.value)}>
        {tasks.map(t => <option key={t} value={t}>{goals[t]}</option>)}
      </select>
    </label>
    <div aria-live="polite">
      <pre>{JSON.stringify({ decision: { possibleTasks: [goal], questions: 0 } }, null, 2)}</pre>
      <p><strong>{names[leader]}</strong> scores {best(goal)} out of 5 for this task. {findings[leader]}</p>
    </div>
    <p>Replace the <code>decision</code> field in the <a href="#request">full request</a> with this one. If several goals are plausible, list them in <code>possibleTasks</code> and allow a follow-up question.</p>
  </section>
}

function PairChallenge() {
  const [selected, setSelected] = useState(() => pairs.findIndex(({ a, b }) => [a, b].includes("scatter") && [a, b].includes("line")))
  const { a, b, gaps, worst } = pairs[selected]
  const bound = budgets[1].decision.guaranteedRegret / 100
  const tied = pairs.filter(pair => pair.worst === bound)
  return (
    <section className="choice-chapter" aria-labelledby="bound">
      <span className="choice-kicker">02 / The value of information</span>
      <h2 id="bound">What can a single question tell you?</h2>
      <p>Suppose you can ask only “Are you tracking trips over time?” A yes leads to the line chart. A no leaves several goals, so the dashboard suggests a scatterplot. That’s why we compare pairs here. A yes-or-no question can lead to at most two different charts.</p>
      <p>Try other options for those two outcomes. Each row shows which of the available charts would serve that goal best and how many points it gives up compared with a free choice.</p>
      <div className="choice-pairs">
        <label>Charts available after the question
          <select value={selected} onChange={event => setSelected(Number(event.target.value))}>
            {pairs.map(({ a, b }, i) => <option key={i} value={i}>{names[a]} + {names[b]}</option>)}
          </select>
        </label>
        <div className="choice-loss choice-loss-head" aria-hidden="true">
          <b>Goal</b><b>Better choice</b><b>Points lost</b>
        </div>
        <div aria-live="polite" aria-atomic="true">
          {tasks.map((t, i) => <div className="choice-loss" key={t}>
            <span>{names[t]}</span>
            <span>{[a, b].filter(c => scores[c][t] === best(t) - gaps[i]).map(c => names[c]).join(" or ")}</span>
            <span className="choice-meter" aria-hidden="true"><TableBar value={gaps[i]} max={5} label={null} /></span>
            <strong>{gaps[i]}<span className="hb-sr"> points behind</span></strong>
          </div>)}
          <p><b>Largest loss · {points(worst)}.</b> {worst === bound
            ? "This pair limits the loss as much as any other pair."
            : "Compare the rows above with the combinations below."}</p>
        </div>
      </div>
      <p>Here’s why even a clever question can’t get the gap down to one. To come within a point of the leader on <strong>unusual days</strong>, you need the scatterplot. For <strong>frequency</strong>, you need the histogram. Neither earns a point for <strong>trend</strong>. You’d need a third ending.</p>
      <p>A line chart and a scatterplot can keep every gap at two or less. Ask “Are you following trips over time?” Show the line for yes and the scatterplot for no. That proves two is possible, and the three-ending argument proves it’s the best you can guarantee.</p>
      <h3>Which goals matter most?</h3>
      <p>These combinations all limit the loss to two points. They preserve the top score for different tasks.</p>
      <div className="choice-ties">
        {tied.map(pair => {
          const protectedGoals = tasks.filter((_, i) => pair.gaps[i] === 0)
          const vulnerable = tasks.find((_, i) => pair.gaps[i] === bound)
          return <div key={pair.a + pair.b}>
            <b>{names[pair.a]} + {names[pair.b]}</b>
            <span>Leads on {protectedGoals.map(t => names[t].toLowerCase()).join(" and ")}.</span>
            <span>Gives up two points on {names[vulnerable].toLowerCase()}.</span>
          </div>
        })}
      </div>
      <p>Suppose the team needs to plan for busy days. The histogram keeps the best score for frequency. A team investigating a station fault could choose a pair with the plain scatterplot instead. Both teams keep the same guarantee.</p>
      <p>With two questions you can reach four endings. Each goal can have its own leader. For an AI assistant, this is a reason to ask a follow-up before drawing. A dashboard with no time for questions can use the first choice and explain what it might miss.</p>
    </section>
  )
}

function Proof() {
  return (
    <section className="choice-chapter" aria-labelledby="lean">
      <span className="choice-kicker">03 / What Lean checks</span>
      <h2 id="lean">What does the proof cover?</h2>
      <p>We checked the reasoning behind the recommendation in <a href="https://lean-lang.org/doc/reference/latest/External-Kernels/">Lean</a>, a language with a proof checker. The checker insists that every step follows from the rules.</p>
      <p>In Semiotic 4 we proved the general rule for any finite score table. Each yes or no question can at most double the number of endings. So a plan with two questions can use at most four charts.</p>
      <p>The useful part is that we can work backwards. Find four charts that cover all the goals within the promised gap. Assign each goal to a chart that covers it. Split the charts into two pairs and ask which pair contains the reader’s goal. One more question picks the chart. The same trick works for any number of questions. That lets the software search sets of charts without trying every possible conversation.</p>
      <p>Rust makes the recommendations and arranges the network. The handbook prepares each possible answer at build time, so changing goals works without a server call.</p>
      <p>The math lab checks the logic separately, including the rule for swapping assignments. It checks all six chart pairs and replays all eleven stops in this example’s conversations against an independent calculation. When we deliberately changed the rule to call a tie an improvement, the proof failed.</p>
      <aside>
        <h3>Where the promise ends</h3>
        <p>The guarantee assumes one fixed goal, truthful answers, the same eligible charts and the same scores. The software can ask about any grouping of the goals and always picks a specific chart for a given sequence of replies. People decide the scores. A zero gap means you matched the best available score. Real readers still need to check whether the chart works for them. The proof covers the model, and the replay checks particular software results. Bugs in the rest of the application remain possible.</p>
      </aside>
      <details className="choice-details" id="request">
        <summary>Reproduce the decision with Semiotic 4</summary>
        <p>Run <code>semiotic4-intent recommend</code> with this JSON as standard input. Set <code>questions</code> to 0, 1 or 2. After each reply, use the corresponding <code>nextQuestion.yes</code> or <code>nextQuestion.no</code> list as <code>possibleTasks</code> and carry forward <code>remainingQuestions</code>. The API reports hundredths of a point.</p>
        <pre>{JSON.stringify(request, null, 2)}</pre>
      </details>
      <nav aria-label="Explore the implementation">
        <Link to="/v4/reference/intent">Chart suggestion</Link>
        <Link to="/v4/reference/network-author">Network layout</Link>
        <Link to="/v4/reference/formal-claims">Proof coverage</Link>
      </nav>
    </section>
  )
}

export default function ChartChoice() {
  return (
    <article className="choice">
      <header>
        <div className="hb-crumb"><Link to="/catalog/examples">Examples</Link><span>/</span>01 · Chart choice</div>
        <h1>What’s a <em>question</em> worth?</h1>
        <p>A bike-share manager wants to understand daily trips. A line chart shows how ridership changes over time. A scatterplot makes it easier to compare warm days with cold ones.</p>
        <p className="choice-intro">What would you want to know? Answer as the manager and watch Semiotic suggest a chart. The links show how well each chart serves each goal on a five-point scale.</p>
      </header>
      <Dialogue />
      <p className="choice-bridge">The first answer narrows the list of goals. For example, choosing time or temperature leaves a choice between tracking trips by day and comparing them with the weather. The next answer tells Semiotic which axis you need.</p>
      <IntentExample />
      <p className="choice-bridge">When the goal is uncertain, Semiotic compares how far each chart falls behind the leader for each possible goal. It picks the chart whose largest loss is smallest. This strategy is called <strong>minimax regret</strong>.</p>
      <Assignment />
      <PairChallenge />
      <Proof />
    </article>
  )
}
