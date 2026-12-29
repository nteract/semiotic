import ArchiveNotice from "./ArchiveNotice.jsx"
import { archiveOnly } from "./archive.js"
import { useDocsTheme } from "../hooks/useDocsTheme"
import React, { lazy, Suspense, useEffect, useRef, useState } from "react"
import { Link, Navigate, useLocation, useNavigate } from "./routing.jsx"
import { editionHref } from "./pagesPaths.js"
import { useScrollRestoration } from "../useScrollRestoration.js"
import { getFeatureSupport } from "./featureSupport.js"
import { dataTable, families, runtimeDashboard, chartChoice, hierarchyStory, ferryStory, stackStory, chartRedirects, chartUpdateExample, playgroundLinks, playgroundRedirects, nativeGuides, pages, pageByPath, sections, sourceUrl, statusLabels } from "./catalog.js"
import { Icon } from "./Art.jsx"
import { Directory, Home, Tag } from "./Directory.jsx"

const Legacy = lazy(() =>
  import("../App.jsx").then((module) => ({ default: module.LegacyDocContent })),
)
const Stacks = lazy(() => import("./examples/Stacks.jsx"))
const Ferries = lazy(() => import("./examples/Ferries.jsx"))
const Hierarchy = lazy(() => import("./examples/Hierarchy.jsx"))
const Dashboard = lazy(() => import("./runtime/Dashboard.jsx"))
const ChartRuntime = lazy(() => import("./runtime/ChartRuntime.jsx"))
const ChartChoice = lazy(() => import("./examples/ChartChoice.jsx"))
const TableArticle = lazy(() => import("./TableArticle.jsx"))
const ChartReport = lazy(() => import("./ChartReport.jsx"))
const Quickstart = lazy(() => import("./Quickstart.jsx"))
const TransactionScatterDemo = lazy(() => import("./TransactionScatterDemo.jsx"))
const SmallMultiples = lazy(() => import("./SmallMultiples.jsx"))
const LedgerExercise = lazy(() => import("./LedgerExercise.jsx"))
const OrdinaryChartArticle = lazy(() => import("./OrdinaryChartArticle.jsx"))
const Reference = lazy(() => import("./Reference.jsx"))
const FrameExplorer = lazy(() => import("./FrameExplorer.jsx"))
const FrameLinks = lazy(() =>
  import("./FrameExplorer.jsx").then((module) => ({ default: module.FrameLinks })),
)
const groups = [
  [
    "Start here",
    [
      ["/", "Overview", "home"],
      ["/v4/reference/visual-literacy", "Design principles", "compass"],
      ["/v4/quickstart", "Quickstart", "play"],
      ["/v4/reference/native-delivery", "Preview downloads", "code"],
      ["/v4/status", "Implementation status", "status"],
      ["/v4/report-card", "Chart report card", "chart"],
    ],
  ],
  [
    "Explore",
    [
      ["/v4/frames", "Frames", "layers"],
      ["/catalog/charts", "Chart library", "chart"],
      ["/catalog/guides", "Guides", "book"],
      ["/catalog/patterns", "Recipes & playgrounds", "layers"],
    ],
  ],
  [
    "Examples",
    [
      ["/catalog/examples", "All examples", "gallery"],
      [runtimeDashboard.path, runtimeDashboard.title, "chart"],
      ["/v4/reference/adapters", "Adapter gallery", "code"],
      [chartChoice.path, chartChoice.title, "compass"],
      [hierarchyStory.path, hierarchyStory.title, "layers"],
      [ferryStory.path, ferryStory.title, "chart"],
      [stackStory.path, stackStory.title, "chart"],
    ],
  ],
  [
    "Reference",
    [
      ["/catalog/reference", "API & contracts", "code"],
      ["/v4/reference/chart-updates", "Data and push updates", "guide"],
      ["/v4/reference/custom-charts", "Custom charts", "layers"],
      ["/v4/reference/physics-frame", "Physics charts", "chart"],
      ["/v4/reference/geo-frame", "GeoFrame and maps", "compass"],
      ["/v4/reference/intent", "Chart suggestion", "chart"],
      ["/v4/reference/chart-metaphors", "Chart metaphors", "layers"],
      ["/v4/reference/record-views", "Linked record views", "layers"],
      ["/v4/reference/continuity", "Observation continuity", "layers"],
      ["/v4/reference/semantic-scene", "Accessibility and evidence", "compass"],
    ],
  ],
]
const refByFamily = {
  Network: "network-author",
  Physics: "physics-frame",
  "XY & time": "chart-updates",
  Categorical: "chart-updates",
  "V4 contracts": "v3-react-profile",
}
function VersionNotice({ support, page, native = false }) {
  if (!support) return null
  const guide = nativeGuides.find((g) => g.source === support.evidence)?.path
  const fallback = refByFamily[page?.family]
  const related =
    support.status === "partial" && (guide || (fallback && "/v4/reference/" + fallback))
  return (
    <aside aria-label="Version support" className={"hb-notice notice-" + support.status}>
      <div className="hb-notice-heading">
        <Icon name="info" />
        <strong>{statusLabels[support.status]}</strong>
        <span>{native ? "Semiotic 4 preview" : "Semiotic 3 reference"}</span>
      </div>
      <dl>
        {support.available && (
          <div>
            <dt>{support.status === "available" && page ? page.title : "Available in v4"}</dt>
            <dd>{support.available}</dd>
          </div>
        )}
        {support.remaining && (
          <div>
            <dt>{support.status === "planned" ? "V3 coverage" : "Still in v3"}</dt>
            <dd>{support.remaining}</dd>
          </div>
        )}
      </dl>
      <div className="hb-notice-links">
        {support.related?.href.startsWith("/") ? (
          <Link to={support.related.href}>{support.related.label}</Link>
        ) : (
          support.related && <a href={support.related.href}>{support.related.label}</a>
        )}
        {related && related !== support.related?.href && (
          <Link to={related}>Read the v4 guide</Link>
        )}
        {page?.path.startsWith("/charts/") && (
          <Link to={"/v4/report-card?chart=" + page.path.slice("/charts/".length)}>Chart report card</Link>
        )}
        {support.evidence && (
          <a href={sourceUrl(support.evidence)}>
            {support.status === "planned" ? "V4 coverage source" : "Implementation source"}
          </a>
        )}
      </div>
    </aside>
  )
}
function Rail({ path, page, onSelect }) {
  return (
    <nav aria-label="Handbook navigation" className="hb-rail-inner">
      {groups.map(([label, items]) => (
        <div className="hb-rail-section" key={label}>
          <h2>{label}</h2>
          {items.map(([url, title, icon]) => {
            const selected = url === path
            const within =
              url.startsWith("/catalog/") &&
              url === "/catalog/" + page?.section &&
              !path.startsWith("/v4/")
            return (
              <React.Fragment key={url}>
                <Link
                  aria-current={selected ? "page" : undefined}
                  className={selected || within ? "selected" : undefined}
                  to={url}
                  onClick={onSelect}
                >
                  <Icon name={icon} />
                  {title}
                </Link>
                {url === "/catalog/charts" && <details className="hb-chart-nav">
                  <summary>Browse charts</summary>
                  {families.map(f => <details key={f.id} open={page?.family === f.title}>
                    <summary>{f.title}</summary>
                    {pages.filter(p => p.section === "charts" && p.family === f.title && p.path !== "/charts")
                      .sort((a, b) => a.title.localeCompare(b.title))
                      .map(p => <Link key={p.path} to={p.path} onClick={onSelect} aria-current={p.path === path ? "page" : undefined}>
                        {p.title}
                      </Link>)}
                  </details>)}
                </details>}
              </React.Fragment>
            )
          })}
        </div>
      ))}
      <div className="hb-rail-section hb-editions">
        <h2>Other editions</h2>
        <a href={editionHref("/v3/")}>
          <Icon name="external" />
          Semiotic 3 docs
        </a>
      </div>
    </nav>
  )
}
const searchIndex = [
  { path: "/", title: "Overview", family: "Documentation" },
  ...sections.map((s) => ({ ...s, family: "Directory" })),
  ...pages,
]
function SearchDialog({ dialog }) {
  const [query, setQuery] = useState("")
  const input = useRef(null)
  const list = useRef(null)
  const navigate = useNavigate()
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length
    ? searchIndex
        .map((page) => {
          const title = page.title.toLowerCase()
          const hay = [
            title,
            page.family,
            page.path,
            page.description,
            page.searchTerms,
            page.support?.available,
            page.support?.remaining,
          ]
            .join(" ")
            .toLowerCase()
          return {
            page,
            rank: words.every((word) => hay.includes(word))
              ? title === query.trim().toLowerCase()
                ? 0
                : title.startsWith(words[0])
                  ? 1
                  : words.every((word) => title.includes(word))
                    ? 2
                    : 3
              : 4,
          }
        })
        .filter(({ rank }) => rank < 4)
        .sort((a, b) => a.rank - b.rank || a.page.title.localeCompare(b.page.title))
        .slice(0, 35)
        .map((hit) => hit.page)
    : [
        "/v4/quickstart",
        "/catalog/charts",
        "/v4/frames",
        "/v4/status",
        "/v4/reference/network-author",
        chartChoice.path,
      ].map((path) => searchIndex.find((p) => p.path === path))
  function select(path) {
    dialog.current.close()
    navigate(path)
  }
  return (
    <dialog
      ref={dialog}
      className="hb-dialog hb-search-dialog"
      aria-label="Search documentation"
      onClose={() => setQuery("")}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close()
      }}
      onKeyDown={(e) => {
        const links = [...list.current.querySelectorAll("a")]
        const index = links.indexOf(document.activeElement)
        if (e.key === "ArrowDown" && links.length) {
          e.preventDefault()
          links[Math.min(index + 1, links.length - 1)].focus()
        }
        if (e.key === "ArrowUp" && index !== -1) {
          e.preventDefault()
          ;(index ? links[index - 1] : input.current).focus()
        }
      }}
    >
      <div className="hb-search-box">
        <Icon name="search" size={22} />
        <input
          ref={input}
          autoFocus
          type="search"
          value={query}
          placeholder="Search the handbook…"
          aria-label="Search the handbook"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hits[0]) {
              e.preventDefault()
              select(hits[0].path)
            }
          }}
        />
        <button onClick={() => dialog.current.close()} aria-label="Close search">
          <Icon name="close" />
        </button>
      </div>
      <div className="hb-search-label" role="status">
        {words.length
          ? hits.length
            ? hits.length === 35
              ? "Top 35 matching pages"
              : "Matching pages"
            : "No matching pages"
          : "Start exploring"}
      </div>
      <ul ref={list}>
        {hits.map((p) => (
          <li key={p.path}>
            <Link to={p.path} onClick={() => dialog.current.close()}>
              <span>
                {p.title}
                <small>{p.family}</small>
              </span>
              {p.support && <Tag status={p.support.status} />}
            </Link>
          </li>
        ))}
      </ul>
    </dialog>
  )
}
export default function Handbook() {
  const location = useLocation()
  const path = location.pathname.replace(/\/+$/, "") || "/"
  const page = pageByPath.get(path)
  const section = sections.find((s) => s.path === path)
  const search = useRef(null)
  const menu = useRef(null)
  const [theme, toggleTheme] = useDocsTheme()
  useScrollRestoration()
  useEffect(() => {
    document.title =
      (page?.title ||
        section?.title ||
        (path === "/" ? "Documentation" : path.startsWith("/blog/") ? "Blog" : "Reference")) +
      " · Semiotic"
    menu.current?.close()
    search.current?.close()
  }, [path, page, section])
  useEffect(() => {
    const keys = (e) => {
      const target = e.target
      const editing = target?.matches?.("input,textarea,select,[contenteditable=true]")
      if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") ||
        (e.key === "/" && !editing && !e.altKey && !e.ctrlKey && !e.metaKey)
      ) {
        e.preventDefault()
        menu.current?.close()
        if (!search.current.open) search.current.showModal()
      }
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [])
  if (path === "/charts") return <Navigate replace to={{ pathname: "/catalog/charts", search: location.search, hash: location.hash }} />
  if (path === "/playground") {
    const params = new URLSearchParams(location.search)
    if (!params.has("family")) params.set("family", "Playground")
    return <Navigate replace to={{ pathname: "/catalog/patterns", search: params.toString(), hash: location.hash }} />
  }
  const redirect = chartRedirects[path] ?? playgroundRedirects[path]
  if (redirect) {
    const [pathname, anchor] = redirect.split("#")
    return <Navigate replace
      to={{ pathname, search: location.search, hash: location.hash || (anchor ? "#" + anchor : "") }}
      state={location.hash && chartRedirects[path] ? { archivedChart: path } : undefined}
    />
  }
  let content
  const depotDemo = path === "/features/small-multiples" || path === "/features/composition"
  const reading = path === "/features/linked-charts" && new URLSearchParams(location.search).get("reading")
  if (path === "/") content = <Home />
  else if (reading === "regional") content = (
    <article className="v4-quickstart v4-linked-dashboard">
      <h1>Regional dashboard</h1>
      <TransactionScatterDemo distributions linked />
      <p><Link to={path}>Explore linked charts</Link></p>
    </article>
  )
  else if (reading === "orders" || reading === "books") content = (
    <article className="v4-quickstart">
      <h1>Read two ledgers</h1>
      <LedgerExercise key={reading} startWith={reading} />
      <p><Link to={path}>Explore the linked dashboard</Link></p>
    </article>
  )
  else if (archiveOnly.has(path)) content = <ArchiveNotice />
  else if (path === "/getting-started") content = <Navigate replace to="/v4/quickstart" />
  else if (path === "/examples") content = <Navigate replace to="/catalog/examples" />
  else if (path === "/frames/physics-frame") content = <Navigate replace to="/v4/reference/physics-frame" />
  else if (page?.family === "Physics" && path.startsWith("/charts/")) content = (
    <article className="handbook-article">
      <h1>{page.title}</h1>
      <Suspense fallback={null}><ChartRuntime key={path} path={path} open /></Suspense>
      {path === "/charts/crucible-chart" && <p>Semiotic 3 archive · <Link to="/examples/rhetorical-crucible">Debate concepts</Link> and <Link to="/examples/latent-crucible">latent topics</Link></p>}
      {path === "/charts/event-drop-chart" && <p>Semiotic 3 archive · <Link to="/examples/watermarks">Watermarks experiment</Link></p>}
      <FrameLinks path={path} />
      <VersionNotice support={page.support} page={page} native />
    </article>
  )
  else if (page === stackStory) content = <Stacks />
  else if (page === ferryStory) content = <Ferries />
  else if (page === hierarchyStory) content = <Hierarchy />
  else if (page === runtimeDashboard) content = <Dashboard />
  else if (page === dataTable) content = <TableArticle />
  else if (page === chartChoice) content = <ChartChoice />
  else if (path === "/v4/frames") content = <FrameExplorer />
  else if (path === "/frames") content = (
    <article className="handbook-article">
      <h1>Semiotic 3 frame components</h1>
      <p>Browse the component APIs for each frame, or <Link to="/v4/frames">explore the Semiotic 4 frame vocabulary</Link>.</p>
      <ul>{pages.filter(entry => entry.path.startsWith("/frames/")).map(entry => (
        <li key={entry.path}><Link to={entry.path}>{entry.title}</Link></li>
      ))}</ul>
    </article>
  )
  else if (path === "/v4/quickstart") content = <Quickstart />
  else if (path === "/v4/report-card") content = <ChartReport />
  else if (path === "/v4/status") content = <Directory statusPage />
  else if (section) content = <Directory key={section.id} section={section} />
  else if (page?.source) content = <Reference key={page.path} page={page} />
  else if (page && (chartUpdateExample(path) || path === "/charts/connected-scatterplot" || path === "/charts/box-plot"))
    content = <OrdinaryChartArticle page={page} notice={<VersionNotice support={page.support} page={page} native />} />
  else
    content = (
      <>
        <VersionNotice support={page?.support || getFeatureSupport(path)} page={page} native={depotDemo} />
        {(page?.path.startsWith("/charts/") ||
          path === "/frames" ||
          page?.path.startsWith("/frames/")) && <FrameLinks path={path} />}
        {depotDemo && (
          <SmallMultiples key={path} overview={path === "/features/composition"} />
        )}
        {path === "/features/linked-charts" && (
          <article className="v4-quickstart v4-linked-dashboard">
            <h2>Follow a region across charts</h2>
            <LedgerExercise />
            <p>Correct the refund and watch the lead change hands. Choose a date range, then save the totals
              as SVG. The file includes the filtered bars and the lead when both regions have different totals.</p>
            <TransactionScatterDemo distributions linked />
          </article>
        )}
        <div className="hb-legacy">
          <p className="hb-archive-note"><strong>Semiotic 3 archive</strong> · The examples and controls below run the v3 library.</p>
          <Legacy theme={theme} />
        </div>
      </>
    )
  const relatedPlaygrounds = playgroundLinks[path]
  if (relatedPlaygrounds) content = (
    <>
      <nav className="hb-text-references" aria-label="Playground examples">
        {relatedPlaygrounds.map(([label, href]) =>
          href.startsWith("/v4/") ? <Link to={href} key={href}>{label}</Link> :
            <a key={href} href={editionHref(href)}>{label}</a>
        )}
      </nav>
      {content}
    </>
  )
  return (
    <div className="hb-app">
      <a href="#handbook-main" className="hb-skip">
        Skip to content
      </a>
      <header className="hb-bar">
        <div className="hb-bar-inner">
          <button
            className="hb-icon-button hb-mobile-menu"
            onClick={() => menu.current.showModal()}
            aria-label="Open navigation"
          >
            <Icon name="menu" />
          </button>
          <Link to="/" className="hb-brand" aria-label="Semiotic documentation overview">
            <img src={editionHref("/assets/img/favicon.png")} alt="" />
            <span>Semiotic</span>
          </Link>
          <span className="hb-brand-rule" />
          <Link to="/" className="hb-brand-docs">
            Docs
          </Link>
          <span className="hb-edition">v4 preview</span>
          <div className="hb-bar-actions">
            <button
              className="hb-search-launch"
              onClick={() => search.current.showModal()}
              aria-label="Search docs"
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Icon name="search" size={16} />
              <span>Search docs</span>
              <kbd>/</kbd>
            </button>
            <a className="hb-source-link" href="https://github.com/nteract/semiotic">
              GitHub <Icon name="external" size={14} />
            </a>
            <button
              className="hb-icon-button"
              onClick={toggleTheme}
              aria-label={"Switch to " + (theme === "light" ? "dark" : "light") + " theme"}
            >
              <Icon name={theme === "light" ? "moon" : "sun"} />
            </button>
          </div>
        </div>
      </header>
      <div className="hb-frame">
        <aside className="hb-rail">
          <Rail path={path} page={page} />
        </aside>
        <main className="hb-main" id="handbook-main" tabIndex="-1">
          {page?.family !== "Physics" && path.startsWith("/charts/") && <Suspense fallback={null}><ChartRuntime key={path} path={path} /></Suspense>}
          <Suspense fallback={<p role="status">Loading page…</p>}>{content}</Suspense>
        </main>
      </div>
      <SearchDialog dialog={search} />
      <dialog
        ref={menu}
        className="hb-dialog hb-menu-dialog"
        aria-label="Navigation menu"
        onClick={(e) => {
          if (e.target === menu.current) menu.current.close()
        }}
      >
        <button
          className="hb-icon-button"
          aria-label="Close navigation"
          onClick={() => menu.current.close()}
        >
          <Icon name="close" />
        </button>
        <Rail path={path} page={page} onSelect={() => menu.current.close()} />
      </dialog>
    </div>
  )
}
