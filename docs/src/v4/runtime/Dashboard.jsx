import React, { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "../routing.jsx"
import { frameworkCharts } from "../../../../experiments/semiotic-4/packages/layout-feed/framework-charts.mjs"
import { linkCharts } from "../../../../experiments/semiotic-4/packages/layout-feed/linked.mjs"
import { RuntimeTabs, Recipe, NativeImage, useRuntime } from "./Runtime.jsx"
import { mountViews } from "./mount.js"
import { bins, browserRequests, bubbleRows, firstFrame, fullRange, histogramRows,
  inRange, nativePlot, nativeRequests, ranges, transfers } from "./press.mjs"

const charts = Object.fromEntries(frameworkCharts.map(([kind, mount, component]) => [kind, { kind, mount, component }]))
const panels = {
  process: ["Process Sankey", "Solid bands show books held. Gaps mean empty stock. Curves show books in transit."],
  histogram: ["Batch size", "Transfers by source station. Drag across bars to brush."],
  bubble: ["Time and volume", "Completion minute × books. Larger dots took longer."]
}
const rangeLabel = ([lo, hi]) => lo + "–" + (hi - 1) + " books"

// Native SVGs stay intact. The handbook maps a drag over the histogram to
// the corresponding pair of already rendered process and bubble charts.
function NativeBrush({ image, range, onBrush }) {
  const anchor = useRef(null)
  const [x, y, width, height] = image.svg.match(/viewBox="([^"]+)"/)[1].split(" ").map(Number)
  function bin(event) {
    const box = event.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(bins.bins - 1, Math.floor(bins.bins * (event.clientX - box.left) / box.width)))
  }
  function drag(event) {
    if (anchor.current === null) return
    const end = bin(event)
    onBrush([Math.min(anchor.current, end) * bins.step, (Math.max(anchor.current, end) + 1) * bins.step])
  }
  return <div className="rt-native-brush">
    <NativeImage image={image} alt="Transfer counts by batch size, stacked by source station" />
    <div aria-hidden="true" className="rt-drag" style={{
      left: -100 * x / width + "%", top: -100 * y / height + "%",
      width: 100 * nativePlot.width / width + "%", height: 100 * nativePlot.height / height + "%"
    }} onPointerDown={event => {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      anchor.current = bin(event)
      drag(event)
    }} onPointerMove={drag} onLostPointerCapture={() => { anchor.current = null }}>
      {String(range) !== String(fullRange) &&
        <span style={{ left: 100 * range[0] / fullRange[1] + "%", right: 100 * (1 - range[1] / fullRange[1]) + "%" }} />}
    </div>
  </div>
}

function sum(rows) {
  return rows.reduce((total, edge) => total + edge.value, 0)
}

export default function Dashboard() {
  const choice = useRuntime()
  const { runtime, isLive } = choice
  const root = useRef(null)
  const live = useRef(null)
  const [count, setCount] = useState(firstFrame)
  const [range, setRange] = useState(fullRange)
  const [highlight, setHighlight] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [replay, setReplay] = useState(null)
  const [size, setSize] = useState(null)
  const [error, setError] = useState("")
  const [loaded, setLoaded] = useState(null)
  const [revision, setRevision] = useState(0)
  const current = useRef({ count, range })
  const edges = transfers.slice(0, count)
  const selected = edges.filter(edge => inRange(edge, range))
  const complete = count === transfers.length
  const requests = isLive ? size && browserRequests(edges, size) : nativeRequests(edges, range)
  const frame = !isLive && replay?.frames[count]
  const images = frame && {
    process: replay.process[frame[range].process],
    bubble: replay.images[frame[range].bubble],
    histogram: replay.images[frame.histogram]
  }
  const available = loaded === runtime && !error

  useEffect(() => {
    const flow = root.current.querySelector("[data-panel=process]")
    const side = root.current.querySelector("[data-panel=histogram]")
    const observer = new ResizeObserver(() => {
      setSize(previous => previous?.flow === flow.clientWidth && previous.side === side.clientWidth
        ? previous : { flow: flow.clientWidth, side: side.clientWidth })
    })
    observer.observe(flow)
    observer.observe(side)
    return () => observer.disconnect()
  }, [])

  function fail(reason) {
    setError(reason instanceof Error ? reason.message : String(reason))
    setPlaying(false)
  }
  function remember(next) {
    current.current.range = next
    setRange(previous => String(next) === String(previous) ? previous : next)
  }
  function brush(next) {
    if (isLive) live.current?.histogram.brush(String(next) === String(fullRange) ? null : { x: next })
    remember(next)
  }
  useEffect(() => {
    setLoaded(null)
    setError("")
    setHighlight(null)
    if (!isLive) {
      let active = true
      Promise.all([
        import("../../../../experiments/semiotic-4/target/docs-assets/runtime-frames.json"),
        import("../../../../experiments/semiotic-4/target/docs-assets/runtime-process.json")
      ]).then(([frames, process]) => {
        if (!active) return
        setReplay({ ...frames.default, process: process.default })
        setLoaded(runtime)
      }).catch(reason => { if (active) fail(reason) })
      return () => { active = false }
    }
    if (!size) return
    const start = current.current
    const initial = browserRequests(transfers.slice(0, start.count), size)
    const views = Object.keys(panels).map(kind => ({
      element: root.current.querySelector("[data-panel=" + kind + "]"), spec: charts[kind], request: initial[kind]
    }))
    return mountViews(runtime, views, async (handles, active) => {
      if (String(start.range) !== String(fullRange)) handles.histogram.brush({ x: start.range })
      const linked = await linkCharts("bindery", Object.fromEntries(
        Object.entries(handles).map(([name, chart]) => [name, { chart }])
      ), {
        onChange(state) {
          if (!active()) return
          remember(state.brushed?.histogram?.x ?? fullRange)
          setHighlight(state.highlight?.members ?? null)
        }
      })
      if (active()) {
        live.current = { ...handles, linked }
        setLoaded(runtime)
      }
      return () => {
        if (live.current?.linked === linked) live.current = null
        linked.dispose()
      }
    }, fail)
  }, [runtime, isLive, size, revision])

  function reset() {
    setPlaying(false)
    current.current = { count: firstFrame, range: fullRange }
    setCount(firstFrame)
    setRange(fullRange)
    setRevision(value => value + 1)
  }
  const advance = useCallback(() => {
    if (!available || complete) return
    const owner = live.current
    const next = transfers[count]
    try {
      if (isLive) {
        if (!owner) return
        owner.process.push({ edges: [next] })
        owner.histogram.push(histogramRows([next]))
        // A bubble push is the next complete point cloud, not a delta.
        owner.bubble.push(bubbleRows(transfers.slice(0, count + 1)))
        owner.linked.refresh().catch(reason => { if (live.current === owner) fail(reason) })
      }
      current.current.count = count + 1
      setCount(count + 1)
      if (count + 1 === transfers.length) setPlaying(false)
    } catch (reason) { fail(reason) }
  }, [isLive, available, complete, count])
  useEffect(() => {
    if (!playing || !available || complete) return
    const timer = setTimeout(advance, 1800)
    return () => clearTimeout(timer)
  }, [playing, available, complete, advance])
  const last = edges.at(-1)
  return <article className="rt-dashboard">
    <header className="rt-head">
      <div><small>Semiotic 4 / Runtime dashboard</small><h1>On the bindery floor</h1></div>
      <Link to="/v4/reference/adapters">Build an adapter ↗</Link>
    </header>
    <RuntimeTabs choice={choice} />
    <section className="rt-desk" aria-label="Bindery playback">
      <div className="rt-controls">
        <strong><i data-playing={playing} />{isLive ? "Simulated stream" : "Snapshot replay"} · {last.endTime} min</strong>
        <button type="button" onClick={() => setPlaying(!playing)} disabled={!available || complete}>{playing ? "Pause" : "Play"}</button>
        <button type="button" onClick={advance} disabled={!available || complete || playing}>Step</button>
        <button type="button" onClick={reset}>Reset</button>
      </div>
      <div className="rt-track"><span style={{ width: 100 * count / transfers.length + "%" }} /></div>
      <div className="rt-metrics">
        <div><small>Transfers in range</small><b data-count>{selected.length} / {count}</b></div>
        <div><small>Books moved</small><b>{sum(selected)}</b></div>
        <div><small>Books shipped</small><b>{sum(selected.filter(row => row.target === "Ship"))}</b></div>
        <div><small>Back to binding</small><b>{sum(selected.filter(row => row.source === "Check" && row.target === "Bind"))}</b></div>
      </div>
    </section>
    <div className="rt-tools">
      <label>Brush <select aria-label="Books per transfer" disabled={!available} value={String(range)}
        onChange={event => brush(event.target.value.split(",").map(Number))}>
        {ranges.map(pair => <option key={String(pair)} value={String(pair)}>{String(pair) === String(fullRange) ? "All sizes" : rangeLabel(pair)}</option>)}
      </select></label>
      <button type="button" disabled={!available} onClick={() => { brush(fullRange); live.current?.linked.pin(null) }}>Clear</button>
      <span role="status">{!available ? error ? "Stopped" : "Preparing views…" : highlight?.length
        ? highlight.join(" · ") : last.id + " · " + last.source + " → " + last.target + " · " + last.value + " books"}</span>
    </div>
    {error && <p role="alert">{error} <button onClick={reset}>Try again</button></p>}
    <div className="rt-grid" ref={root} data-ready={available} data-target={runtime}>
      {Object.entries(panels).map(([kind, [name, caption]], index) => (
        <section className="rt-panel" key={kind}>
          <h2><span>0{index + 1}</span> {name}</h2>
          <p>{caption}</p>
          <div className="rt-surface" data-panel={kind}>
            {images && (kind === "histogram"
              ? <NativeBrush image={images.histogram} range={range} onBrush={brush} />
              : <NativeImage image={images[kind]} alt={name + " for " + selected.length + " selected transfers"} />)}
          </div>
        </section>
      ))}
    </div>
    <p className="rt-note">{isLive
      ? "Hover a solid band to read the stock at that moment. Select a mark to pin it. Brushing fades unrelated marks. Opening stock is inferred from all transfers so far."
      : "The handbook replays precomputed frames and maps each brush to filtered SVGs. Opening stock is inferred from the selected transfers. The ledger lists handoff times."}
      {" "}A book can move several times. Only transfers to Ship count as shipped.</p>
    <details className="rt-recipe"><summary>Transfer ledger · {selected.length} in range</summary>
      <table><thead><tr>{["Run", "Route", "Minute", "Books"].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{selected.map(row => <tr key={row.id} data-match={highlight?.includes(row.id)}>
          <td>{row.id}</td><td>{row.source} → {row.target}</td><td>{row.startTime}–{row.endTime}</td><td>{row.value}</td>
        </tr>)}</tbody></table>
    </details>
    {requests && Object.keys(panels).map(kind => {
      const spec = charts[kind]
      return <Recipe key={kind} choice={choice} spec={spec} component={spec.component}
        request={requests[isLive ? kind : spec.component]} image={images?.[kind]} />
    })}
  </article>
}
