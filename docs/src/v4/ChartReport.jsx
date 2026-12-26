import React, { useEffect, useRef, useState } from "react"
import { Link, useSearchParams } from "./routing.jsx"
import { sourceUrl } from "./catalog.js"
import { editionHref } from "./pagesPaths.js"
import { compareReports, countStates, reportRows } from "./reportModel.js"
import "./chartReport.css"

const dataHref = editionHref("/chart-report.json")

export default function ChartReport() {
  const [report, setReport] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch(dataHref, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw Error()
        return response.json()
      })
      .then(setReport)
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [])
  if (error) return <p role="alert">Could not load the <a href={dataHref}>chart ratings</a>. Reload the handbook to retry.</p>
  if (!report) return <p role="status">Loading chart report…</p>
  return <Report report={report} />
}

const meanings = {
  met: "The cited implementation, contract or example meets the stated check.",
  limited: "Only part of the check is supported. Open the chart for the constraint.",
  gap: "A required capability is absent from the assessed v4 surface.",
  unknown: "The report lacks sufficient evidence to decide.",
  na: "The question does not apply, for example reduced motion on a static view."
}

function Rating({ states, state, previous }) {
  return <span className="cr-rating" data-state={state}>
    {previous && <small>{states[previous]} → </small>}{states[state]}
  </span>
}

function Method({ report }) {
  return <details className="cr-method">
    <summary>What counts as met?</summary>
    <p>Each fraction counts checks met in full over applicable checks. Limited, gap and unverified stay in the denominator. Only “Not applicable” drops out. A color repeats the written rating. There is no overall grade.</p>
    <dl>{Object.entries(report.states).map(([state, label]) =>
      <div key={state}><dt><span className="cr-rating" data-state={state}>{label}</span></dt><dd>{meanings[state]}</dd></div>
    )}</dl>
    <p>Mounted means an interactive browser host exists. Headless covers a layout or simulation without a named chart mount. A recipe prepares an existing chart. For physics, the gallery shows the still reading of the simulation. Search by any v3 schema name to find the related entry. A shared destination can use a different API. Scores describe v4. The <Link to="/v4/status">implementation directory</Link> compares versions.</p>
    <p>By runtime tracks what each consumer test exercises. A first page can contain fewer rows than the source. Identical readings and mark positions still leave fonts, paint and interaction to check. The native columns cover snapshots, so browser keyboard and live mount tests do not apply there.</p>
    <p>Registry entries come from the chart inventories and frame examples. Computed examples run when the docs build. Source reviews follow a shared contract or a maintainer’s assessment of an implementation or test.</p>
    <p>The build checks the field binding path on two sales records at a normal size and again in a one-pixel plot. It also reads chart owners, framework exports, task profiles, frame examples, metaphor studies and proof claims. The <a href={sourceUrl("scripts/lib/v4-docs-report-card.mjs")}>rubric</a> also records reviewed judgments, including MCP support and rendering limits. A Lean entry names a specific model. It gives no blanket guarantee for a renderer or for reader comprehension.</p>
    <p>Download the JSON before a change. On the next build, compare it locally. Only identical chart IDs, check IDs and questions count. New and removed questions are excluded. When adding support, update the relevant registry or reviewed rule, cite the check and rebuild the handbook.</p>
  </details>
}

function MigrationGuide({ report, link }) {
  const { migration: totals, charts } = report
  const tools = charts.flatMap(c => c.migrations.map(({ name, action }) => ({ name, action, id: c.id })))
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
  const paths = [
    ["convert", totals.conversions, "Convert supported props"],
    ["request", totals.requests, "Write a v4 request"],
    ["prepare", totals.prepared, "Open a prepared view"],
    ["retain", totals.retained, "Keep the v3 workflow"]
  ]
  return <details className="cr-study cr-migrations">
    <summary>Moving from v3 · {totals.browserTools} of {totals.tools} tools map to {totals.browserViews} browser views</summary>
    <p>Choose your v3 tool to see the entry point and what changes. A live feed can share a view with a fixed dataset.
      Only {totals.conversions} tools have a <Link to="/v4/reference/v3-react-profile">prop converter</Link> for use with the same V4 renderers.
      Each accepts a subset of v3 props.</p>
    <dl>{paths.map(([action, count, label]) =>
      <div key={action}>
        <dt><strong>{count}</strong> {label}</dt>
        <dd>{tools.filter(t => t.action === action).map(t =>
          <Link key={t.name} to={link({ chart: t.id })}>{t.name}</Link>
        )}</dd>
      </div>
    )}</dl>
    <p>These <a href={sourceUrl("scripts/lib/v4-docs-migrations.mjs")}>API decisions</a> cover v3 schema tools.
      Check the ratings separately for interaction, rendering and runtime support.</p>
  </details>
}

function MigrationNotes({ chart }) {
  if (!chart.migrations.length) return null
  return <section className="cr-study cr-migrations" aria-label="Moving from v3">
    {chart.migrations.map(({ name, guidance, api, module, action }) =>
      <div key={name}>
        <strong>{name}</strong>{" · "}
        {api ? <>Use <code>{api}</code> from <code>{module}</code>.</> : "Keep this workflow in v3."}
        {action === "convert" && <> See <Link to="/v4/reference/v3-react-profile">supported props</Link>.</>}
        {action === "prepare" && <> It returns the request for a mounted chart. <Link to={api === "calendarView"
          ? "/v4/reference/custom-charts#calendar" : api === "valueView" ? "/v4/reference/custom-charts#value"
            : api === "rangeView" ? "/v4/reference/custom-charts#range"
              : "/v4/reference/physics-frame#a-reading-without-motion"}>Try the example</Link></>}
        <p>{guidance}</p>
      </div>
    )}
  </section>
}

function Baseline({ report, comparison, setComparison }) {
  const input = useRef(null)
  const [issue, setIssue] = useState("")
  async function read(event) {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ""
    try {
      if (file.size > 4000000) throw Error("Choose a snapshot under 4 MB.")
      const snapshot = JSON.parse(await file.text())
      const { changes, compared } = compareReports(report, snapshot)
      setComparison({ name: file.name, compared, changes, only: changes.size > 0 })
      setIssue("")
    } catch (error) {
      setIssue(error instanceof SyntaxError ? "Choose a report card JSON file." : error.message)
    }
  }
  return <>
    <div className="cr-actions">
      <a download="semiotic-chart-report.json" href={dataHref}>Download JSON</a>
      <button type="button" onClick={() => input.current.click()}>Compare snapshot</button>
      <input type="file" hidden ref={input} aria-label="Earlier report" accept=".json,application/json" onChange={read} />
      <Method report={report} />
    </div>
    {issue && <p role="alert">{issue}</p>}
    {comparison && <div className="cr-comparison">
      <span role="status">Compared {comparison.compared.toLocaleString("en")} ratings with {comparison.name} locally. {comparison.changes.size} entries changed. Arrows run from earlier to current.</span>
      <label><input type="checkbox" checked={comparison.only} onChange={event => setComparison({ ...comparison, only: event.target.checked })} /> Changes only</label>
      <button type="button" onClick={() => setComparison(null)}>Clear snapshot</button>
    </div>}
  </>
}

function Field({ label, value, onChange, children }) {
  return <label>{label}<select value={value || ""} onChange={e => onChange(e.target.value)}>{children}</select></label>
}

function Filters({ report, params, update, group, measure, choices }) {
  const { charts, states } = report
  return <div className="cr-filters">
    <label>Find a chart<input type="search" placeholder="Name, v3 tool or task" value={params.get("q") || ""} onChange={e => update({ q: e.target.value })} /></label>
    {["family", "surface"].map(key =>
      <Field key={key} label={key === "family" ? "Family" : "Surface"} value={params.get(key)} onChange={value => update({ [key]: value })}>
        <option value="">All</option>
        {[...new Set(charts.map(c => c[key]))].sort().map(value => <option key={value}>{value}</option>)}
      </Field>
    )}
    <Field label="Frame" value={params.get("frame")} onChange={frame => update({ frame })}>
      <option value="">All frames</option>
      {report.frames.map(f => <option key={f.id} value={f.id}>{f.id}</option>)}
    </Field>
    <Field label="Capability" value={group?.id} onChange={group => update({ group, check: "", measure: "" })}>
      <option value="">All capabilities</option>
      {report.groups.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
    </Field>
    {measure && <Field label="Consumer check" value={measure.id} onChange={measure => update({ measure, check: "" })}>
      {group.measures.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
    </Field>}
    {group && <Field label={measure ? "Runtime" : "Check"} value={params.get("check")} onChange={check => update({ check })}>
      <option value="">{measure ? "All runtimes" : "All checks"}</option>
      {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
    </Field>}
    <Field label="Contains rating" value={params.get("state")} onChange={state => update({ state })}>
      <option value="">Any rating</option>
      {Object.entries(states).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </Field>
  </div>
}

function Fraction({ charts, checks, changed }) {
  const { met, applicable, limited, gap, unknown } = countStates(charts, checks)
  const text = met + " met of " + applicable + " applicable, " + limited + " limited, " + gap + " gaps, " + unknown + " unverified"
  return <span className="cr-count" title={text}>
    <span aria-hidden="true">{applicable ? met + "/" + applicable : "N/A"}</span>
    <span className="cr-hidden">{text}</span>
    {changed && <sup><span aria-hidden="true">Δ</span><span className="cr-hidden">Rating changed</span></sup>}
    <span className={checks[0].runtime ? "cr-meter cr-runtime-meter" : "cr-meter"} aria-hidden="true">{checks.map(c =>
      <i key={c.id} data-state={charts[0].outcomes[c.id].state} />
    )}</span>
  </span>
}

function Matrix({ report, group, params, update, changes, link, only }) {
  const single = group?.checks.find(c => c.id === params.get("check"))
  const measure = group?.measures?.find(m => m.id === (single?.measure || params.get("measure"))) || group?.measures?.[0]
  const choices = measure ? group.checks.filter(c => c.measure === measure.id) : group?.checks
  const checks = single ? [single] : choices || report.groups.flatMap(g => g.checks)
  const columns = group ? checks : report.groups
  const rows = reportRows(report.charts, checks, params, only ? changes : null)
  return <>
    <Filters {...{ report, params, update, group, measure, choices }} />
    <div className="cr-caption">
      <strong role="status">{rows.length} of {report.charts.length} entries</strong>
      <button type="button" onClick={() => update(null)}>Reset filters</button>
      {group && <Link to={group.guide}>Read the guide</Link>}
    </div>
    {single && <p className="cr-question">{single.question} <a href={sourceUrl(single.evidence)}>Source</a></p>}
    {measure && !single && <p className="cr-question">{measure.question}</p>}
    <p className="cr-hint">{group ? (single ? "Select the heading to return to all checks in this capability." : "Select a check heading for the question.") : "Select a heading for the checks behind each fraction. Open a chart to see its evidence."}{changes && " Δ marks a change."}</p>
    {!group && <div className="cr-legend">
      <span>Met / applicable</span>
      {Object.entries(report.states).map(([state, label]) => <span key={state}><i data-state={state} />{label}</span>)}
    </div>}
    {rows.length > 0 && <div className="cr-scroll" tabIndex={0} role="region" aria-label="Scrollable chart comparison">
      <table className={group ? "cr-checks" : "cr-overview"}>
        <caption className="cr-hidden">Chart ratings by {group ? "check" : "capability"}. Column totals cover the visible rows.</caption>
        <thead><tr>
          <th scope="col">Chart<small>{group ? "Met by entry" : "Checks met"}</small></th>
          {columns.map(column => {
            const { met, applicable } = countStates(rows, group ? [column] : column.checks)
            return <th key={column.id} scope="col">
              <button type="button" onClick={() => update(group ? { check: single ? "" : column.id } : { group: column.id, check: "" })}>{column.label}</button>
              <small>{applicable ? met + "/" + applicable : "N/A"}</small>
            </th>
          })}
        </tr></thead>
        <tbody>{rows.map(chart => <tr key={chart.id}>
          <th scope="row"><Link to={link({ chart: chart.id })}>{chart.title}</Link><small>{chart.surface}</small></th>
          {columns.map(column => {
            const before = changes?.get(chart.id)
            return <td key={column.id}>{group
              ? <Rating states={report.states} state={chart.outcomes[column.id].state} previous={before?.get(column.id)} />
              : <Fraction charts={[chart]} checks={column.checks} changed={column.checks.some(c => before?.has(c.id))} />}
            </td>
          })}
        </tr>)}</tbody>
      </table>
    </div>}
    {!rows.length && <p>No entries match these filters.</p>}
  </>
}

// The direction matters. A question lost from one disclosure can be gained
// when the reader follows the same link in reverse.
const roles = {
  shared: "Either chart",
  lost: "Only this chart",
  gained: "Only the other chart",
  joint: "Both together",
  missing: "Neither, even together"
}

function Studies({ chart, link }) {
  return chart.studies.map(study => <details className="cr-study" key={study.id}>
    <summary>{study.name} · {study.cases.toLocaleString("en")} cases</summary>
    <p>{study.domain} {study.limit}</p>
    {study.peers.map(peer => <div key={peer.chart}>
      <strong>{study.label} → <Link to={link({ chart: peer.chart, group: "metaphor", check: "" })}>{peer.label}</Link></strong>
      <dl>{Object.entries(roles).map(([role, label]) => {
        const questions = peer.answers.filter(a => a.role === role)
        return questions.length > 0 && <div key={role}><dt>{label}</dt><dd>{questions.map(q => q.question).join(" · ")}</dd></div>
      })}</dl>
    </div>)}
  </details>)
}

function RuntimeCard({ report, group, chart, previous, only }) {
  const measures = group.measures.filter(m => !only || group.checks.some(c => c.measure === m.id && previous?.has(c.id)))
  return <>
    <p className="cr-hint">Select “Met” to inspect the test. A gap means the necessary chart or renderer is missing. Unverified means the test does not establish this behavior.</p>
    <div className="cr-scroll" tabIndex={0} role="region" aria-label="Consumer checks by runtime">
      <table>
        <caption className="cr-hidden">Consumer tests for {chart.title}</caption>
        <thead><tr><th scope="col">Runtime</th>{measures.map(m => <th key={m.id} scope="col">
          <Link to={"/v4/report-card?group=consumers&measure=" + m.id}>{m.label}</Link>
        </th>)}</tr></thead>
        <tbody>{group.runtimes.map(name => <tr key={name}>
          <th scope="row">{name}</th>
          {measures.map(m => {
            const check = group.checks.find(c => c.runtime === name && c.measure === m.id)
            if (only && !previous?.has(check.id)) return <td key={m.id}>—</td>
            const outcome = chart.outcomes[check.id]
            const rating = <Rating states={report.states} state={outcome.state} previous={previous?.get(check.id)} />
            return <td key={m.id} title={check.question}>
              {outcome.state === "met" ? <a href={sourceUrl(outcome.evidence || check.evidence)}
                aria-label={name + " · " + m.label + " · Met · Consumer test"}>{rating}</a> : rating}
            </td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </>
}

function NativeExample({ chart }) {
  const { component } = chart
  const [styled, setStyled] = useState(false)
  const nativeSource = styled && chart.styledSource ? chart.styledSource : chart.nativeSource
  const file = chart.id + (styled ? "-styled" : "")
  const payload = value => "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(value, null, 2) + "\n")
  return <details className="cr-study" key={component}>
    <summary>Try the native snapshot</summary>
    <p>This is the source used to check {component} across runtimes. Use it with Rust, Python or Node.
      The MCP download wraps the same data in the arguments for <code>renderChart</code>.</p>
    {chart.styledSource && <label>
      <input type="checkbox" checked={styled} onChange={event => setStyled(event.target.checked)} />
      Use a dark theme and highlight a reading
    </label>}
    <div className="cr-caption">
      <a download={file + ".json"} href={payload(nativeSource)}>Download native JSON</a>
      <a download={file + "-mcp.json"} href={payload({ component, nativeSource })}>Download MCP arguments</a>
      <Link to="/v4/reference/native-delivery">Rendering instructions</Link>
    </div>
    <pre><code>{JSON.stringify(nativeSource, null, 2)}</code></pre>
  </details>
}

function Card({ report, group, link, chart, changes, update, only }) {
  const previous = changes?.get(chart.id)
  const groups = group ? [group] : report.groups
  const frames = report.frames.filter(f => chart.layers.some(l => l.frame === f.id))
  return <>
    <div className="cr-caption">
      <Link to={link({ chart: "" })}>← Back to comparison</Link>
      <Link to={chart.href}>Open handbook entry</Link>
      {chart.review && <Link to={chart.review}>Try the review sample</Link>}
      {chart.fixture && <a href={sourceUrl(chart.fixture)}>Example source</a>}
    </div>
    <p className="cr-meta">{[chart.family, chart.surface, chart.component, chart.mount, chart.adapterName !== chart.component && chart.adapterName].filter(Boolean).join(" · ")}</p>
    {chart.nativeSource && <NativeExample chart={chart} />}
    <MigrationNotes chart={chart} />
    <div className="cr-filters">
      <Field label="Chart" value={chart.id} onChange={chart => update({ chart })}>
        {report.charts.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
      </Field>
      <Field label="Capability" value={group?.id} onChange={group => update({ group, check: "", measure: "" })}>
        <option value="">All capabilities</option>
        {report.groups.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
      </Field>
    </div>
    {group && <button className="cr-all" type="button" onClick={() => update({ group: "", check: "" })}>Show all capabilities</button>}
    {only && !groups.some(g => g.checks.some(c => previous?.has(c.id))) && <p>No ratings changed here.</p>}
    {groups.map(g => {
      const checks = g.checks.filter(c => !only || previous?.has(c.id))
      if (!checks.length) return null
      return <section className="cr-group" key={g.id}>
        <div className="cr-caption">
          <h2>{g.label}</h2>
          <Fraction charts={[chart]} checks={checks} />
          <Link to={g.guide}>Guide</Link>
        </div>
        {g.measures ? <RuntimeCard {...{ report, group: g, chart, previous, only }} /> : <ul>{checks.map(c => {
          const outcome = chart.outcomes[c.id]
          return <li key={c.id}>
            <Rating states={report.states} state={outcome.state} previous={previous?.get(c.id)} />
            <div>
              <strong>{c.label}</strong> <span>{c.question}</span>
              {outcome.note && <p>{outcome.note}</p>}
            </div>
            <a href={sourceUrl(outcome.evidence || c.evidence)} aria-label={report.methods[c.method] + " for " + c.label}>{report.methods[c.method]}</a>
          </li>
        })}</ul>}
        {g.id === "frames" && frames.length > 0 && <details className="cr-study">
          <summary>Readings shared with other charts</summary>
          <p>These layers come from the handbook examples. Follow a question to compare other charts that can address it.</p>
          <dl>{frames.map(f => <div key={f.id}>
            <dt>{f.id}</dt>
            <dd><Link to={"/v4/report-card?frame=" + f.id}>{f.question}</Link>{" "}
              {Array.from(new Set(chart.layers.filter(l => l.frame === f.id).flatMap(l => l.layers))).join(", ")}
            </dd>
          </div>)}</dl>
        </details>}
        {g.id === "metaphor" && <Studies chart={chart} link={link} />}
      </section>
    })}
  </>
}

const highlights = [
  ["rank", "Ranked for intent"],
  ["ready", "Ready requests"],
  ["mcpInput", "Native MCP input"],
  ["atlas", "Entries in the atlas"],
  ["fidelity", "Full fidelity verified"]
]

function Report({ report }) {
  const [params, setParams] = useSearchParams()
  const [comparison, setComparison] = useState(null)
  const heading = useRef(null)
  const id = params.get("chart")
  const chart = report.charts.find(c => c.id === id || c.href === "/charts/" + id)
  const group = report.groups.find(g => g.id === params.get("group"))
  const last = useRef(id)
  useEffect(() => {
    if (last.current !== id) {
      last.current = id
      heading.current.focus()
      heading.current.scrollIntoView({ block: "start" })
    }
  }, [id])
  function next(values) {
    if (!values) return new URLSearchParams()
    const result = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value) result.set(key, value)
      else result.delete(key)
    }
    return result
  }
  const update = values => setParams(next(values), { replace: true })
  const link = values => "/v4/report-card?" + next(values)
  return <div className="hb-directory cr-report">
    <div className="hb-crumb">
      <Link to="/">Documentation</Link><span>/</span>
      {chart ? <Link to="/v4/report-card">Chart report card</Link> : "Chart report card"}
    </div>
    <h1 tabIndex={-1} ref={heading}>{chart?.title || "Chart report card"}</h1>
    {!chart && <>
      <p className="hb-deck">Compare {report.charts.length} entries across {report.groups.flatMap(g => g.checks).length} checks. What can a reader inspect, an agent explain and a developer ship?</p>
      <p><Link to="/v4/report-card?group=consumers">Compare runtimes</Link> · <Link to="/v4/examples/runtime-dashboard">Try the runtime dashboard</Link> · <Link to="/v4/reference/adapters">Adapter gallery</Link></p>
      <nav className="cr-highlights" aria-label="All entries meeting a check">
        {highlights.map(([id, label]) => {
          const group = report.groups.find(g => g.checks.some(c => c.id === id))
          const count = report.charts.filter(c => c.outcomes[id].state === "met").length
          return <Link key={id} to={"/v4/report-card?group=" + group.id + "&check=" + id + (count ? "&state=met" : "")}>
            <strong>{count}</strong>{label}
          </Link>
        })}
      </nav>
      <MigrationGuide report={report} link={link} />
    </>}
    <p className="cr-hint">{report.scope}</p>
    <Baseline report={report} comparison={comparison} setComparison={setComparison} />
    {chart
      ? <Card {...{ report, chart, group, update, link }} changes={comparison?.changes} only={comparison?.only} />
      : <Matrix {...{ report, group, params, update, link }} changes={comparison?.changes} only={comparison?.only} />}
  </div>
}
