import React, { useEffect, useRef, useState } from "react"
import {
  mountPlot,
  trendView,
  mountSankey,
  mountTree,
  mountFlowMap,
  mountStackedBar,
} from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { createLinkedDashboard } from "../../../experiments/semiotic-4/packages/layout-feed/linked.mjs"
import { connectionHistory } from "../../../experiments/semiotic-4/examples/connection-history.mjs"
import { annotatedTrend } from "../../../experiments/semiotic-4/examples/annotated-trend.mjs"
import "./quickstart.css"
import "./live-reading.css"

const titles = { bars: "Bar segment", flow: "Sankey link", map: "Map route", tree: "Tree leaf" }
const messages = [
  "P17 carries eight crates from Seattle to Chicago. Three shipments are on the ledger.",
  "P17 actually shipped eleven crates from Oakland. The stack changes sender, the Sankey reroutes, the map gets a new origin and the tree leaf changes parent.",
  "P20 fills the fourth slot. P17 stays pinned. A new shipment can change the scale and the space left for each branch.",
  "P21 enters. The oldest shipment, P17, leaves all four views and the pin clears.",
]
const actions = ["Correct P17", "Add P20", "Add P21", "Start again"]

export function Transfers() {
  const root = useRef(null),
    story = useRef(null)
  const [reading, show] = useState(null)
  const [busy, wait] = useState(true)
  const [error, fail] = useState("")
  function advance(step, example) {
    wait(true)
    const action = ["start", "correct", "append", "append"][step]
    example[action]()
      .then((result) => {
        if (story.current === example) show({ ...result, step })
      })
      .catch((e) => {
        if (story.current === example) fail(e.message)
      })
      .finally(() => {
        if (story.current === example) wait(false)
      })
  }
  useEffect(() => {
    const example = connectionHistory(
      root.current,
      { mountStackedBar, mountFlowMap, mountTree, mountSankey },
      createLinkedDashboard,
    )
    story.current = example
    advance(0, example)
    return () => {
      story.current = null
      example.dispose()
    }
  }, [])
  const step = reading?.step ?? 0
  return (
    <section className="v4-live-reading" aria-label="Track shipment P17">
      <h2>Follow one shipment through a correction</h2>
      <p>Hover a shipment to find it in the other views. Each panel uses the same four-record ledger.</p>
      <div className="v4-quickstart-controls">
        <button disabled={busy || !!error} onClick={() => advance((step + 1) % 4, story.current)}>
          {actions[step]}
        </button>
        <strong>{reading?.rows.length ?? 0} of 4 slots used</strong>
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status">{reading && messages[step]}</p>
      <div ref={root} className="v4-live-grid" />
      {(step === 1 || step === 2) && (
        <>
          <h3>How far did P17 move on screen?</h3>
          <dl>
            {Object.entries(reading.marks).map(([id, mark]) => (
              <div key={id}>
                <dt>{titles[id]}</dt>
                <dd>{mark.distance.toFixed(1)} px</dd>
              </div>
            ))}
          </dl>
          <p>
            Each distance compares the centers of a mark’s bounds in the two 300 × 190 plots. It measures
            layout movement in plot pixels.
          </p>
        </>
      )}
    </section>
  )
}

export function Trend() {
  const parent = useRef(null),
    detail = useRef(null),
    story = useRef(null)
  const toggle = useRef(null)
  const [open, expand] = useState(false)
  const [ready, enable] = useState(false)
  const [error, fail] = useState("")
  useEffect(() => {
    let alive = true
    annotatedTrend(parent.current, detail.current, { trendView, mountPlot }, "canvas", (mark) => {
      if (alive && mark && toggle.current?.getAttribute("aria-expanded") === "false") toggle.current.click()
    })
      .then((example) => {
        if (!alive) return example.dispose()
        story.current = example
        enable(true)
      })
      .catch((e) => {
        if (alive) fail(e.message)
      })
    return () => {
      alive = false
      story.current?.dispose()
      story.current = null
    }
  }, [])
  async function change() {
    const active = story.current
    enable(false)
    try {
      if (open) active.back()
      else await active.open()
      if (story.current === active) expand(!open)
    } catch (e) {
      if (story.current === active) fail(e.message)
    } finally {
      if (story.current === active) enable(true)
    }
  }
  return (
    <section className="v4-live-reading" aria-label="Explore dock throughput">
      <h2>From one mark to six observations</h2>
      <p>
        The diamond marks the start of the second shift. Select the miniature or press Enter on it to inspect
        each hour.
      </p>
      <div ref={parent} />
      <div className="v4-quickstart-controls">
        <button ref={toggle} aria-expanded={open} disabled={!ready} onClick={change}>
          {open ? "Back to dock" : "Open hourly chart"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div ref={detail} />
    </section>
  )
}
