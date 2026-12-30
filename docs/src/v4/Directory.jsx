import React from "react"
import { DataTable } from "@semiotic-experiment/scatter-react/presentation"
import { Link, useSearchParams } from "./routing.jsx"
import { editionHref } from "./pagesPaths.js"
import OrchardArt from "./OrchardArt.jsx"
import StackArt from "./StackArt.jsx"
import FerryArt from "./FerryArt.jsx"
import { runtimeDashboard, hierarchyStory, ferryStory, stackStory, nativeExamples, families, pages, statusLabels } from "./catalog.js"
import images from "../../../experiments/semiotic-4/target/docs-assets/gallery-images.json"
import { FamilyGlyph, Icon, PublishingChord } from "./Art.jsx"

const thumbnails = new Set(images)
const authorGuides = new Set(
  [
    "chart-updates",
    "chart-furniture",
    "chart-communication",
    "native-delivery",
    "semantic-scene",
    "stream-primitives",
    "interaction",
    "tooltip",
    "temporal-stability",
    "semantic-frames",
    "frame-combinations",
    "animation",
    "axis-labels",
    "network-author",
    "physics-frame",
    "browser-host",
    "v3-react-profile",
    "migration-measurements",
  ].map((slug) => "/v4/reference/" + slug),
)
const sectionIcon = {
  charts: "chart",
  guides: "guide",
  examples: "gallery",
  patterns: "layers",
  reference: "code",
}
const descriptions = {
  xy: "Position, change and time series",
  categorical: "Compare groups and distributions",
  network: "Relationships, flows and hierarchies",
  geo: "Location and spatial patterns",
  physics: "Follow individual observations as they settle or combine",
  value: "Words, metrics and tables",
}
export function Tag({ status }) {
  if (!status) return null
  return <span className={"hb-tag hb-tag-" + status}>{statusLabels[status]}</span>
}
function FeaturedExample({ page }) {
  const orchard = page === hierarchyStory
  const stacks = page === stackStory
  const ferry = page === ferryStory
  return (
    <Link to={page.path} className={"hb-featured-example" + (stacks ? " hb-stacks" : ferry ? " hb-ferry" : orchard ? " hb-orchard" : "")}>
      {stacks ? <StackArt /> : ferry ? <FerryArt /> : orchard ? <OrchardArt /> : page === runtimeDashboard ? (
        <svg aria-hidden="true" viewBox="0 0 240 128" fill="none">
          {[0, 1, 2, 3].map(i => (
            <g key={i} transform={`translate(12 ${22 + 26 * i})`}>
              <path d="M0 0 H208" stroke="#fff" opacity=".28" />
              {i < 3 && <path d={`M${i * 38} 0 l48 26 m-8 -26 l66 26 m-14 -26 l36 26`} stroke={["#7be2c9", "#ffcb86", "#bea8ff"][i]} strokeWidth="10" />}
            </g>
          ))}
        </svg>
      ) : <svg aria-hidden="true" viewBox="0 0 240 128" fill="none">
        {["#bfa5ff", "#69e0cc", "#ffa37e", "#f8d775"].map((ink, i) => (
          <g key={ink} stroke={ink}>
            <path d={`M30 ${22 + i * 28} H210`} strokeWidth="5" />
            <path d={`M30 ${22 + i * 28} C120 ${22 + i * 28},120 ${22 + [1, 0, 3, 2][i] * 28},210 ${22 + [1, 0, 3, 2][i] * 28}`} strokeWidth="9" />
            <circle cx="30" cy={22 + i * 28} r="8" fill={ink} />
            <rect x="199" y={14 + i * 28} width="22" height="16" rx="4" stroke="#fff" fill="#fff" />
          </g>
        ))}
      </svg>}
      <div>
        <small>Semiotic 4 · Example {String(nativeExamples.indexOf(page) + 1).padStart(2, "0")}</small>
        <strong>{page.title}</strong>
        <p>{page.description}</p>
      </div>
      <span aria-hidden="true">→</span>
    </Link>
  )
}
export function Home() {
  return (
    <>
      <div className="hb-crumb">
        Documentation <span>/</span> Overview
      </div>
      <section className="hb-hero">
        <div className="hb-hero-copy">
          <h1>
            The chart <br />
            <em>handbook.</em>
          </h1>
          <p>Semiotic is a data visualization library for building accessible charts and interactive dashboards. Link views, stream live data and customize how complex relationships appear.</p>
          <Link className="hb-primary" to="/v4/quickstart">
            Build your first chart
          </Link>
        </div>
        <Link
          className="hb-hero-figure"
          to="/charts/chord-diagram"
          aria-label="Explore the chord diagram and its v4 support"
        >
          <PublishingChord />
          <span className="figure-caption">
            Publishing workflow <span>V4 chord diagram</span>
          </span>
        </Link>
      </section>
      <section className="hb-home-section">
        <div className="hb-section-head">
          <h2>Chart library</h2>
          <Link to="/catalog/charts">Browse all charts</Link>
        </div>
        <p className="hb-stage-explainer">
          Semiotic 4 can also suggest charts for a reader’s goal, handle events that arrive out of order and trace a mark back to its source records.{" "}
          <Link to="/v4/frames">Explore charts by frame</Link> to find shared ways of reading data.
        </p>
        <div className="hb-family-grid">
          {families.map((family) => (
            <Link
              className={"hb-family family-" + family.id}
              to={"/catalog/charts?family=" + family.id}
              key={family.id}
            >
              <FamilyGlyph id={family.id} />
              <div>
                <h3>{family.title}</h3>
                <p>{descriptions[family.id]}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
      <section className="hb-home-section">
        <div className="hb-section-head">
          <h2>Examples</h2>
          <Link to="/catalog/examples">All examples</Link>
        </div>
        {nativeExamples.map(page => <FeaturedExample key={page.path} page={page} />)}
      </section>
      <section className="hb-home-section">
        <div className="hb-section-head">
          <h2>Author guides</h2>
          <Link to="/catalog/guides">Browse guides</Link>
        </div>
        <div className="hb-reading-list">
          {[
            [
              "/v4/reference/chart-updates",
              "Data and push updates",
              "Give one chart initial rows, a stream, or both.",
            ],
            [
              "/v4/reference/axis-labels",
              "Axis tick labels",
              "Request numeric ticks or measure a custom axis.",
            ],
            [
              "/v4/reference/motion-annotations",
              "Read motion in a still chart",
              "Compare speed and direction on a harbor map, even with animation off.",
            ],
            [
              "/v4/reference/animation",
              "Animate a chart update",
              "Time an entrance, wait for exits and observe when the marks settle.",
            ],
            [
              "/v4/reference/network-author",
              "Network layout controls",
              "Set priorities for crossings, groups and return links.",
            ],
            [
              "/v4/reference/semantic-scene",
              "Inspect a chart’s evidence",
              "Find which rows became marks and which rows a keyboard or table reader can reach.",
            ],
            [
              "/v4/reference/native-delivery",
              "Use the preview outside the browser",
              "Run the native commands, display a chart in a notebook or start a local MCP server.",
            ],
          ].map(([path, title, description]) => (
            <Link to={path} key={path}>
              <Icon name="book" />
              <div>
                <strong>{title}</strong>
                <p>{description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </>
  )
}
export function Directory({ section, statusPage = false }) {
  const [params, setParams] = useSearchParams()
  const text = params.get("q") || ""
  const family = params.get("family") === "wordcloud" ? "value" : params.get("family") || ""
  const status = params.get("status") || ""
  const order = (a, b) => a.title.localeCompare(b.title)
  const source = pages.filter((p) =>
    statusPage
      ? p.section === "charts" && p.path !== "/charts"
      : (p.section === section.id || (section.id === "guides" && authorGuides.has(p.path))) &&
        p.path !== "/charts",
  )
  const familyOptions =
    section?.id === "charts" || statusPage
      ? families
      : [...new Set(source.map((p) => p.family))].sort().map((title) => ({ id: title, title }))
  const activeFamily = familyOptions.find((option) => option.id === family)
  const supported = source.filter((p) => p.support?.status === "partial").length
  const shown = source
    .filter(
      (p) =>
        (!activeFamily || activeFamily.title === p.family) &&
        (!status || status === p.support?.status) &&
        [p.title, p.family, p.description, p.searchTerms].join(" ")
          .toLowerCase()
          .includes(text.toLowerCase().trim()),
    )
    .sort(order)
  function filter(name, value) {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(name, value)
    else next.delete(name)
    setParams(next, { replace: true })
  }
  return (
    <div className="hb-directory">
      <div className="hb-crumb">
        <Link to="/">Documentation</Link>
        <span>/</span>
        {statusPage ? "Implementation status" : section.title}
      </div>
      <h1>{statusPage ? "Implementation status" : section.title}</h1>
      <p className="hb-deck">
        {statusPage
          ? `Of ${source.length} chart types in this handbook, ${supported} have a partial v4 implementation. Open a chart to see which host, layout and options you can use.`
          : section.description}
      </p>
      {section?.id === "reference" && (
        <nav className="hb-text-references" aria-label="Plain-text references">
          <span>Plain text</span>
          <a href={editionHref("/llms.txt")}>V4 index</a>
          <a href={editionHref("/llms-full.txt")}>Full v4 reference</a>
          <a href={editionHref("/v3/llms.txt")}>V3 index</a>
        </nav>
      )}
      {section?.id === "patterns" && (!family || family === "Playground") && (
        <p className="hb-stage-explainer">
          <a href={editionHref("/v4-examples/chart-updates/index.html")}>Compare initial data and pushed updates</a>{" "}
          on a histogram, heatmap, line, scatterplot or waterfall.
        </p>
      )}
      {section?.id === "charts" && (
        <p className="hb-stage-explainer">
          <Link to="/v4/frames">Browse by frame</Link> to combine readings across chart families. Or compare capabilities in the <Link to="/v4/report-card">chart report card</Link>.
        </p>
      )}
      {statusPage && (
        <p className="hb-stage-explainer">
          “Partial in v4” ranges from a working layout to a mounted, interactive chart.
          {source.some((p) => p.support?.status === "planned") &&
            " “V3 only” identifies a chart currently available through the v3 library."}{" "}
          Each chart page describes the difference. The <Link to="/v4/report-card">chart report card</Link> breaks support down by capability.
        </p>
      )}
      <div className="hb-filters">
        <label className="hb-filter-search">
          <Icon name="search" />
          <input
            aria-label="Filter by name"
            type="search"
            placeholder={"Find " + (statusPage ? "a chart" : section.title.toLowerCase()) + "…"}
            value={text}
            onChange={(e) => filter("q", e.target.value)}
          />
        </label>
        <label>
          <span className="hb-sr">Filter by topic</span>
          <select value={activeFamily?.id || ""} onChange={(e) => filter("family", e.target.value)}>
            <option value="">All topics</option>
            {familyOptions.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="hb-sr">Filter by v4 support</span>
          <select value={status} onChange={(e) => filter("status", e.target.value)}>
            <option value="">All support levels</option>
            {Object.entries(statusLabels)
              .filter(([id]) => source.some((p) => p.support?.status === id))
              .map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="hb-results-count" role="status">
        {shown.length} {shown.length === 1 ? "entry" : "entries"}
      </div>
      {section?.id === "examples" ? (
        <>
          {nativeExamples.filter(page => shown.includes(page)).map(page => <FeaturedExample key={page.path} page={page} />)}
          {shown.some(p => !nativeExamples.includes(p)) && <h2>Semiotic 3 gallery</h2>}
          <ul className="hb-gallery-grid">
            {shown.filter(p => !nativeExamples.includes(p)).map((p) => {
              const image = p.path.split("/").pop() + ".png"
              return (
                <li key={p.path}>
                  <Link to={p.path}>
                    {thumbnails.has(image) && (
                      <img
                        loading="lazy"
                        decoding="async"
                        src={editionHref("/examples/og/" + image)}
                        width="600"
                        height="315"
                        alt=""
                      />
                    )}
                    <div>
                      <Tag status={p.support?.status} />
                      <strong>{p.title}</strong>
                      {p.description && <p>{p.description}</p>}
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      ) : section?.id === "charts" || statusPage ? (
        <div className="hb-directory-list hb-chart-list">
          <DataTable caption="Charts by family and support level" data={shown} rowKey={p => p.path}
            columns={[
              { label: "Chart", value: p => p.title, summary: false,
                render: p => <Link to={p.path}>
                  <FamilyGlyph id={families.find(f => f.title === p.family)?.id} />
                  <strong>{p.title}</strong><span className="hb-sr">{statusLabels[p.support?.status]}</span>
                </Link> },
              { label: "Family", value: p => p.family },
              { label: "Support", value: p => statusLabels[p.support?.status], render: p => <Tag status={p.support?.status} /> }
            ]} />
        </div>
      ) : (
        <ul className="hb-directory-list">
          {shown.map((p) => (
            <li key={p.path}>
              <Link to={p.path}>
                <span className="hb-row-icon">
                  <Icon name={sectionIcon[p.section]} />
                </span>
                <span className="hb-row-main">
                  <strong>{p.title}</strong>
                  <small>{p.family}</small>
                </span>
                <Tag status={p.support?.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!shown.length && (
        <div className="hb-empty">
          <p>No pages match these filters.</p>
          <button type="button" onClick={() => setParams({})}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  )
}
