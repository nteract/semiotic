import React, { lazy, Suspense, useEffect, useRef, useState } from "react"
import { RendererReference } from "./RendererReference.jsx"
import { Link, useLocation, useSearchParams } from "./routing.jsx"
import { editionHref } from "./pagesPaths.js"
import { facts, frames, chartProfiles } from "./chartFrames.js"
import { chartConfigurations, chartRedirects, chartUpdateExample, pages } from "./catalog.js"
import { Tag } from "./Directory.jsx"
import "./frames.css"

const BranchExample = lazy(() => import("./BranchExample.jsx"))
const IntentExample = lazy(() => import("./IntentExample.jsx"))
const PortExample = lazy(() => import("./PortExample.jsx"))
const TransferExample = lazy(() => import("./TransferExample.jsx"))
const chartPages = pages
  .filter(({ path }) => path.startsWith("/charts/"))
  .sort((a, b) => a.title.localeCompare(b.title))
const oldFrames = pages.filter(({ path }) => path.startsWith("/frames/"))
const frameById = new Map(frames.map((frame) => [frame.id, frame]))
const factById = new Map(facts.map((fact) => [fact.id, fact]))
const enumerate = new Intl.ListFormat("en", { type: "conjunction" })

// Each link opens one reading found in examples of the old component.
const relatedReadings = {
  "/frames/xy-frame": ["measurements", "sequences"],
  "/frames/ordinal-frame": ["groups", "parts", "distributions"],
  "/frames/network-frame": ["connections", "flows", "hierarchies"],
  "/frames/geo-frame": ["places", "flows"],
  "/frames/physics-frame": ["dynamics", "distributions"],
}

function queryFor(ids, together = false) {
  const query = new URLSearchParams()
  for (const id of ids) query.append("frame", id)
  if (together && ids.length > 1) query.set("scope", "layer")
  return query
}

function explorerLink(ids, together = false) {
  const search = queryFor(ids, together).toString()
  return "/v4/frames" + (search ? "?" + search : "")
}

export function FrameLinks({ path, preserveArchivedBookmarks = false }) {
  const { hash, search, state } = useLocation()
  const configurations = chartConfigurations(chartProfiles, path)
  useEffect(() => {
    if (!hash) return
    let id
    try {
      id = decodeURIComponent(hash.slice(1).split(":~:")[0])
    } catch {
      return
    }
    if (!id || id.toLowerCase() === "top") return
    const heading = document.getElementById(id)
    if (heading) heading.scrollIntoView()
    else if (preserveArchivedBookmarks) {
      // A named v4 configuration stays here. Other old bookmarks belong to
      // the article that supplied the URL, including a retired chart alias.
      const alias = state?.archivedChart
      const original = chartRedirects[alias]?.split("#")[0] === path ? alias : path
      window.location.replace(editionHref("/v3" + original + search + hash))
    }
  }, [path, hash, search, state, preserveArchivedBookmarks])
  if (!configurations.length) return (
    <nav className="hb-frame-links" aria-label="Related v4 frames">
      <Link to="/v4/frames">Explore v4 frames</Link>
      {(relatedReadings[path] ?? []).map((id) => (
        <Link key={id} to={explorerLink([id])}>{frameById.get(id).label}</Link>
      ))}
    </nav>
  )
  return (
    <nav aria-label="Chart frames">
      {configurations.map(([href, { title, reading, matches }]) => {
        const id = href.split("#")[1]
        const archive = Object.keys(chartRedirects).find((path) => chartRedirects[path] === href)
        return (
          <div key={href} id={id} className="hb-frame-links">
            {title ? <strong>{title}</strong> : <Link to="/v4/frames">Frames in this example</Link>}
            {matches.map(({ frame }) => (
              <Link key={frame} to={explorerLink([frame])}>{frameById.get(frame).label}</Link>
            ))}
            <p>{reading}</p>
            {archive && (
              <p>
                <a href={editionHref(chartUpdateExample(path))}>Try initial data and pushes in v4</a>
                {" · "}<a href={editionHref("/v3" + archive)}>Original v3 example</a>
              </p>
            )}
          </div>
        )
      })}
    </nav>
  )
}

function matchConfiguration(memberships, selected, together) {
  if (!selected.length) return memberships
  const matches = selected.map((id) => memberships.find(({ frame }) => frame === id))
  if (matches.some((match) => !match)) return null
  if (!together) return matches
  const shared = matches[0].layers.filter((layer) =>
    matches.every(({ layers }) => layers.includes(layer)),
  )
  return shared.length ? matches.map((match) => ({ ...match, layers: shared })) : null
}

function LayerReadings({ matches }) {
  const layers = new Map()
  for (const { frame, layers: witnesses } of matches) {
    for (const layer of witnesses) {
      if (!layers.has(layer)) layers.set(layer, [])
      layers.get(layer).push(frameById.get(frame).label)
    }
  }
  return [...layers].map(([layer, labels]) => (
    <small key={layer} className="hb-layer-reading">
      <span>{layer.replaceAll("-", " ")}</span> · {labels.join(", ")}
    </small>
  ))
}

function FrameExample({ id, title, children }) {
  const { hash } = useLocation()
  const ref = useRef(null)
  const [open, setOpen] = useState(hash === "#" + id)
  useEffect(() => {
    if (hash === "#" + id) {
      setOpen(true)
      ref.current?.scrollIntoView()
    }
  }, [hash, id])
  return (
    <details
      id={id}
      ref={ref}
      className="hb-frame-example"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{title}</summary>
      {open && (
        <Suspense fallback={<p role="status">Loading the comparison…</p>}>{children}</Suspense>
      )}
    </details>
  )
}

export default function FrameExplorer() {
  const [params, setParams] = useSearchParams()
  const selected = [...new Set(params.getAll("frame"))]
  const together = selected.length > 1 && params.get("scope") === "layer"
  const unknown = selected.filter((id) => !frameById.has(id))
  const results = chartPages.flatMap((page) => {
    const configurations = chartConfigurations(chartProfiles, page.path).flatMap(([href, profile]) => {
      const matches = matchConfiguration(profile.matches, selected, together)
      return matches ? [{ href, title: profile.title, matches }] : []
    })
    return configurations.length ? [{ page, configurations }] : []
  })
  function toggle(id, checked) {
    const current = new URLSearchParams(window.location.search)
    const next = new Set(current.getAll("frame"))
    if (checked) next.add(id)
    else next.delete(id)
    setParams(queryFor([...next], current.get("scope") === "layer"), { preventScrollReset: true })
  }
  return (
    <div className="hb-directory hb-frame-explorer">
      <div className="hb-crumb">
        <Link to="/">Documentation</Link>
        <span>/</span>Frames
      </div>
      <h1>Frames</h1>
      <p className="hb-deck">
        A frame describes a way to read a chart. A Sankey ribbon connects two stages, points from a
        source to a destination and carries an amount. Those same features let you trace shipments
        on a flow map.
      </p>
      <p className="hb-frame-guide">
        Each frame has a short list of requirements. One layer, such as the shipment routes, must
        satisfy all of them. Other layers can add other frames.{" "}
        <Link to="/v4/reference/semantic-frames">Read the frame rules and proofs</Link> or{" "}
        <Link to="/v4/reference/frame-combinations">find an example for every frame pair</Link>.{" "}
        <Link to="/v4/reference/visual-literacy">See what each frame can teach a reader</Link>.
      </p>
      <p><RendererReference /></p>
      <details className="hb-old-frames">
        <summary>Semiotic 3 frame components</summary>
        <p>For component props and v4 porting status, open the original frame reference.</p>
        <ul>
          {oldFrames.map(({ path, title }) => (
            <li key={path}>
              <Link to={path}>{title}</Link>
            </li>
          ))}
        </ul>
      </details>
      <ul className="hb-frame-presets" aria-label="Worked combinations">
        <li>
          <Link to={explorerLink(["connections", "flows"], true)}>Trace a weighted transfer</Link>
          <p>Process Sankey and Flow Map both connect endpoints with amounts.</p>
        </li>
        <li>
          <Link to={explorerLink(["dynamics", "distributions"])}>
            Follow motion into a distribution
          </Link>
          <p>Galton Board shows beads in motion and the counts in their landing bins.</p>
        </li>
      </ul>
      <FrameExample id="shipments" title="Compare the same shipments in two charts">
        <TransferExample />
      </FrameExample>
      <FrameExample
        id="branch-layout"
        title="Shorten horizontal branch travel in trees and clusters"
      >
        <BranchExample />
      </FrameExample>
      <FrameExample id="flow-ports" title="Uncross a fan of Sankey ribbons">
        <PortExample />
      </FrameExample>
      <FrameExample id="reader-priorities" title="Say which reading matters most">
        <IntentExample />
      </FrameExample>
      <a className="hb-frame-jump" href="#matching-charts">
        Jump to matching charts
      </a>
      <div className="hb-frame-finder">
        <div className="hb-frame-controls">
          <fieldset className="hb-frame-options">
            <legend>Choose frames</legend>
            {frames.map(({ id, label, question }) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={selected.includes(id)}
                  aria-labelledby={"frame-name-" + id}
                  aria-describedby={"frame-help-" + id}
                  onChange={(e) => toggle(id, e.currentTarget.checked)}
                />
                <span>
                  <strong id={"frame-name-" + id}>{label}</strong>
                  <small id={"frame-help-" + id}>{question}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {selected.length > 1 && (
            <fieldset className="hb-frame-scope">
              <legend>Where should they appear?</legend>
              {[
                ["Anywhere in the chart", false],
                ["Together on one layer", true],
              ].map(([label, same]) => (
                <label key={label}>
                  <input
                    type="radio"
                    name="frame-scope"
                    checked={together === same}
                    onChange={() =>
                      setParams(queryFor(selected, same), { preventScrollReset: true })
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <section className="hb-frame-results" aria-labelledby="matching-charts">
          <h2 id="matching-charts" tabIndex={-1}>
            Matching charts
          </h2>
          <p>
            Each result has a configuration that supports all the selected frames. Layer names show
            which marks to read. Each chart’s badge gives its current v4 implementation status.
          </p>
          {selected.some((id) => frameById.has(id)) && (
            <details className="hb-frame-rules" key={selected.join(",")}>
              <summary>What qualifies a layer?</summary>
              <dl>
                {frames
                  .filter(({ id }) => selected.includes(id))
                  .map((frame) => {
                    const implied = frames.filter(
                      (other) =>
                        other.id !== frame.id &&
                        other.requires.every((id) => frame.requires.includes(id)),
                    )
                    return (
                      <React.Fragment key={frame.id}>
                        <dt>{frame.label}</dt>
                        <dd>
                          {frame.description} The layer needs{" "}
                          {enumerate.format(
                            frame.requires.map((id) => factById.get(id).label.toLowerCase()),
                          )}
                          .
                          {implied.length > 0 &&
                            ` This also satisfies ${enumerate.format(implied.map((other) => other.label))} on that layer.`}
                        </dd>
                      </React.Fragment>
                    )
                  })}
              </dl>
            </details>
          )}
          <div className="hb-frame-summary">
            <p role="status">
              {results.length} {results.length === 1 ? "chart" : "charts"}
              {selected.length > 0
                ? together
                  ? " with these frames on one layer"
                  : " with every selected frame"
                : " in the handbook"}
            </p>
            {selected.length > 0 && (
              <button type="button" onClick={() => setParams({})}>
                Clear frames
              </button>
            )}
          </div>
          {unknown.length > 0 && <p>Unrecognized frame in this link: {unknown.join(", ")}.</p>}
          {!results.length && (
            <p>
              {together
                ? "Try looking anywhere in the chart, or remove a frame."
                : "Remove a frame to broaden the search."}
            </p>
          )}
          <ul className="hb-directory-list" aria-label="Matching chart examples">
            {results.map(({ page, configurations }) => (
              <li key={page.path}>
                <Link to={configurations[0].href}>
                  <span className="hb-row-main">
                    <strong>{page.title}</strong>
                    {configurations.map(({ href, title, matches }) => (
                      <React.Fragment key={href}>
                        {title && <small>{title}</small>}
                        <LayerReadings matches={matches} />
                      </React.Fragment>
                    ))}
                  </span>
                  <Tag status={page.support.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
