import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  chartConfigurations,
  chartUpdateExample,
  playgroundLinks,
  nativeGuides,
  pages,
  sections,
  sourceUrl,
  statusLabels
} from "../../docs/src/v4/catalog.js"
import { buildReportCard } from "./v4-docs-report-card.mjs"
import { referenceHref } from "../../docs/src/v4/referenceMarkdown.js"

function catalogEntry({ path, title, support }, profiles) {
  const configurations = chartConfigurations(profiles, path)
  const label = support ? statusLabels[support.status] : "Directory"
  const details = [
    ...configurations.map(([href, { title, reading, matches }]) => {
      const label = title ? `[${title}](${href})` : "Documented reading"
      const frames = matches.map(({ frame, layers }) => frame + " (" + layers.join(", ") + ")").join(", ")
      return `${label}: ${reading} Semantic frames: ${frames}.`
    }),
    chartUpdateExample(path) && `[Try initial data and pushes in v4](${chartUpdateExample(path)}).`,
    ...(playgroundLinks[path] ?? []).map(([label, href]) => `[${label}](${href}).`),
    support?.available,
    support?.remaining && "Remaining in v3: " + support.remaining,
    support?.related && `[${support.related.label}](${support.related.href})`,
    support?.evidence && `[Implementation](${sourceUrl(support.evidence)})`
  ].filter(Boolean)
  return `- [${title}](${path}) — ${label}. ${details.join(" ")}`.trimEnd()
}

// Markdown is served as text at the site root. Preserve the contracts' code
// examples and resolve their prose links just as the HTML reference reader does.
function contractText(root, guide) {
  const markdown = readFileSync(resolve(root, guide.source), "utf8")
  let fence
  return markdown
    .split("\n")
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
      if (fence) {
        if (marker?.startsWith(fence) && line.trim() === marker)
          fence = undefined
        return line
      }
      if (marker) {
        fence = marker
        return line
      }
      return line.replace(
        /\]\(([^()\s]+)\)/g,
        (_, href) => `](${referenceHref(guide, href)})`
      )
    })
    .join("\n")
    .trimEnd()
}

export function writeV4MachineDocs(root, output, chartFrames) {
  writeFileSync(resolve(output, "chart-report.json"), JSON.stringify(buildReportCard(chartFrames)) + "\n")
  const index =
    [
      "# Semiotic 4 handbook",
      "> Semiotic 4 is the Rust and WebAssembly experiment. Its current interfaces are documented in the v4 contracts. Restored Semiotic 3 pages describe the v3 API. The implementation notes below identify which parts work in v4.",
      "[Quickstart](/v4/quickstart) · [Implementation status](/v4/status) · [Chart report card](/v4/report-card) · [Chart ratings](/chart-report.json) · [Full v4 contract text](/llms-full.txt)",
      "[Original Semiotic 3 index](/v3/llms.txt) · [Original Semiotic 3 complete reference](/v3/llms-full.txt)",
      ...sections.flatMap((section) => [
        `## [${section.title}](${section.path})`,
        pages
          .filter((page) => page.section === section.id)
          .map((page) => catalogEntry(page, chartFrames))
          .join("\n")
      ])
    ].join("\n\n") + "\n"
  const contracts = nativeGuides.map((guide) =>
    [
      `[Read ${guide.title} in the handbook](${guide.path})`,
      contractText(root, guide)
    ].join("\n\n")
  )
  writeFileSync(resolve(output, "llms.txt"), index)
  writeFileSync(
    resolve(output, "llms-full.txt"),
    [index.trimEnd(), "## Current v4 contracts", ...contracts].join("\n\n") +
      "\n"
  )
}
