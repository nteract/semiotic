import React, { lazy, Suspense, useEffect, useMemo, useRef } from "react"
import { Link, useLocation, useNavigate } from "./routing.jsx"
import { handbookRoute, publishedEdition } from "./pagesPaths.js"
import { hierarchyStory, ferryStory, stackStory, chartChoice, pageByPath, sourceUrl } from "./catalog.js"
import { renderReference } from "./referenceMarkdown.js"
import treemapReview from "../../../experiments/semiotic-4/target/treemap-adaptive.html?url"
import annotationReview from "../../../experiments/semiotic-4/target/annotations/index.html?url"
import "./reference.css"

const ReaderStudy = lazy(() => import("./ReaderStudy.jsx"))
const EncodingExample = lazy(() => import("./EncodingExample.jsx"))
const CustomChartsExample = lazy(() => import("./CustomChartsExample.jsx"))
const Transfers = lazy(() => import("./LiveReading.jsx").then(module => ({ default: module.Transfers })))
const Trend = lazy(() => import("./LiveReading.jsx").then(module => ({ default: module.Trend })))
const EvidenceExample = lazy(() => import("./EvidenceExample.jsx"))
const NetworkMotionExample = lazy(() => import("./NetworkMotionExample.jsx"))
const MotionExample = lazy(() => import("./MotionExample.jsx"))
const RuntimeGallery = lazy(() => import("./runtime/ChartRuntime.jsx").then(module => ({ default: module.RuntimeGallery })))
const GeoExample = lazy(() => import("./GeoExample.jsx"))
const ShiftExample = lazy(() => import("./ShiftExample.jsx"))
const MatrixExample = lazy(() => import("./MatrixExample.jsx"))
const DecisionExample = lazy(() => import("./DecisionExample.jsx"))
const RecordExample = lazy(() => import("./RecordExample.jsx"))
const MetaphorAtlas = lazy(() => import("./MetaphorAtlas.jsx"))
const ContinuityExample = lazy(() => import("./ContinuityExample.jsx"))
const CommunicationExample = lazy(() => import("./CommunicationExample.jsx"))

const files = import.meta.glob("../../../experiments/semiotic-4/contracts/*.md", {
  query: "?raw",
  import: "default",
})
const articles = new Map(
  Object.entries(files).map(([file, load]) => [
    file.slice("../../../".length),
    lazy(async () => {
      const markdown = await load()
      return { default: ({ page }) => <Article page={page} markdown={markdown} /> }
    }),
  ]),
)

function Article({ page, markdown }) {
  const { html, titleId } = useMemo(() => renderReference(page, markdown), [page, markdown])
  const article = useRef(null)
  const { hash } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    if (!hash) return
    const frame = requestAnimationFrame(() => {
      let id
      try {
        id = decodeURIComponent(hash.slice(1))
      } catch {
        return
      }
      const heading = document.getElementById(id)
      if (heading && article.current?.contains(heading)) heading.scrollIntoView()
    })
    return () => cancelAnimationFrame(frame)
  }, [hash, page.path])

  function follow(event) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const anchor = event.target.closest?.("a[href]")
    if (!anchor || anchor.target || anchor.hasAttribute("download")) return
    const url = new URL(anchor.href)
    if (url.origin !== window.location.origin) return
    if (publishedEdition && !url.pathname.startsWith("/v4/")) return
    const path = publishedEdition ? handbookRoute(url.pathname.slice(3)) : url.pathname
    if (!pageByPath.has(path)) return
    event.preventDefault()
    navigate(path + url.search + url.hash)
  }

  return (
    <article className="handbook-article v4-contract" ref={article}>
      <header>
        <h1 id={titleId}>{page.title}</h1>
        <a className="v4-contract-source" href={sourceUrl(page.source)}>
          View Markdown source
        </a>
      </header>
      {["intent", "insights", "visual-literacy"].includes(page.path.split("/").pop()) && (
        <p>Explore three readers and one logbook in <Link to={ferryStory.path}>{ferryStory.title}</Link>.</p>
      )}
      {["visual-literacy", "annotations", "treemap-optimality", "temporal-stability"].includes(page.path.split("/").pop()) && (
        <p>Explore the market in <Link to={hierarchyStory.path}>{hierarchyStory.title}</Link>.</p>
      )}
      {page.path === "/v4/reference/treemap-adaptive" && (
        <p><a href={treemapReview} target="_blank" rel="noreferrer">Compare both layouts and inspect all eight scores</a></p>
      )}
      {page.path === "/v4/reference/annotations" && <p><a href={annotationReview} target="_blank" rel="noreferrer">Try the streaming annotation example</a></p>}
      {page.path === "/v4/reference/adapters" && (
        <Suspense fallback={<p role="status">Loading chart samples…</p>}><RuntimeGallery /></Suspense>
      )}
      {page.path === "/v4/reference/animation" && (
        <>
          <Suspense fallback={<p role="status">Loading network layouts…</p>}><NetworkMotionExample /></Suspense>
          <p><Link to="/v4/reference/theming">Try pending textures and live stock updates in the warehouse notebook</Link></p>
        </>
      )}
      {page.path === "/v4/reference/theming" && (
        <Suspense fallback={<p role="status">Opening the warehouse…</p>}><EncodingExample /></Suspense>
      )}
      {page.path === "/v4/reference/custom-charts" && (
        <Suspense fallback={<p role="status">Loading custom charts…</p>}><Trend /><CustomChartsExample /></Suspense>
      )}
      {page.path === "/v4/reference/chart-furniture" && (
        <Suspense fallback={<p role="status">Loading the clinic comparison…</p>}><ShiftExample /></Suspense>
      )}
      {page.path === "/v4/reference/interaction" && (
        <Suspense fallback={<p role="status">Loading the clinics…</p>}><MatrixExample /></Suspense>
      )}
      {page.path === "/v4/reference/insights" && (
        <Suspense fallback={<p role="status">Loading the express…</p>}><EvidenceExample /></Suspense>
      )}
      {page.path === "/v4/reference/motion-annotations" && (
        <Suspense fallback={<p role="status">Reading the harbor…</p>}><MotionExample /></Suspense>
      )}
      {page.path === "/v4/reference/geo-frame" && (
        <Suspense fallback={<p role="status">Loading the Baltic routes…</p>}><GeoExample /></Suspense>
      )}
      {page.path === "/v4/reference/intent" && (
        <>
          <p>Explore the network of chart choices in <Link to={chartChoice.path}>{chartChoice.title}</Link></p>
          <Suspense fallback={<p role="status">Loading the chart choices…</p>}>
            <DecisionExample />
          </Suspense>
        </>
      )}
      {page.path === "/v4/reference/record-views" && (
        <Suspense fallback={<p role="status">Opening the studios…</p>}><RecordExample /></Suspense>
      )}
      {page.path === "/v4/reference/chart-metaphors" && (
        <Suspense fallback={<p role="status">Loading comparisons…</p>}>
          <MetaphorAtlas />
        </Suspense>
      )}
      {page.path === "/v4/reference/continuity" && (
        <>
          <p>Compare what two charts can tell you in <Link to={stackStory.path}>{stackStory.title}</Link>.</p>
          <Suspense fallback={<p role="status">Loading the ticket queue…</p>}>
            <ContinuityExample />
            <Transfers />
          </Suspense>
        </>
      )}
      {page.path === "/v4/reference/chart-communication" && (
        <Suspense fallback={<p role="status">Loading shift example…</p>}>
          <CommunicationExample />
        </Suspense>
      )}
      <div
        className="v4-contract-content"
        onClick={follow}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </article>
  )
}

export default function Reference({ page }) {
  const { search } = useLocation()
  if (page.path === "/v4/reference/insights" && new URLSearchParams(search).has("study"))
    return <Suspense fallback={<p role="status">Loading study…</p>}><ReaderStudy key={search} search={search} /></Suspense>
  const Content = articles.get(page.source)
  if (!Content) throw Error("Missing contract source: " + page.source)
  return (
    <Suspense fallback={<p role="status">Loading {page.title}…</p>}>
      <Content page={page} />
    </Suspense>
  )
}
