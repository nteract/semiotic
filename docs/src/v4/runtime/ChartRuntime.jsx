import React, { useEffect, useRef, useState } from "react"
import { Link, useLocation } from "../routing.jsx"
import catalog from "../../../../experiments/semiotic-4/target/docs-assets/runtime-catalog.json"
import { NativeImage, Recipe, RuntimeTabs, useRuntime } from "./Runtime.jsx"
import { mountViews } from "./mount.js"

function Example({ entry }) {
  const { component, live, image, source } = entry
  const choice = useRuntime(Boolean(live), Boolean(image))
  const host = useRef(null)
  const [error, setError] = useState("")
  const [loaded, setLoaded] = useState(false)
  const { runtime, isLive } = choice
  useEffect(() => {
    setError("")
    setLoaded(false)
    if (!isLive) return
    return mountViews(runtime, [{ element: host.current, spec: live, request: live.request }],
      async (handles, active) => {
        const scene = await handles[live.kind].semanticScene()
        if (!active()) return
        if (!scene.table.rows.length) throw Error("The chart returned an empty table")
        setLoaded(true)
      }, reason => setError(reason.message || String(reason)))
  }, [runtime, isLive, live])
  return <>
    <RuntimeTabs choice={choice} />
    {error && <p role="alert">{error}</p>}
    {isLive
      ? <div className="rt-single" data-kind={live.kind} ref={host} aria-busy={!loaded && !error} />
      : <NativeImage image={image} />}
    <Recipe choice={choice} spec={live} component={component} request={isLive ? live.request : source} image={!isLive && image} />
    <p className="rt-caption">This preview uses the v4 chart sample.{" "}
      <Link to={"/v4/examples/runtime-dashboard?runtime=" + runtime}>See the linked dashboard</Link></p>
  </>
}

export default function ChartRuntime({ path }) {
  const location = useLocation()
  const entry = catalog[path]
  const [expanded, setExpanded] = useState(() => new URLSearchParams(location.search).has("runtime"))
  if (!entry) return null
  return <details className="rt-compare" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Try {entry.component} in {entry.live ? "browser and native environments" : "native environments"}</summary>
    {expanded && <Example entry={entry} />}
  </details>
}

export function RuntimeGallery() {
  const [path, setPath] = useState("/charts/process-sankey")
  return <section className="rt-compare" aria-label="Adapter gallery">
    <label className="rt-tools">Chart sample
      <select value={path} onChange={event => setPath(event.target.value)}>
        {Object.entries(catalog).sort(([, a], [, b]) => a.component.localeCompare(b.component))
          .map(([key, entry]) => <option key={key} value={key}>{entry.component}</option>)}
      </select>
    </label>
    <Example key={path} entry={catalog[path]} />
  </section>
}
