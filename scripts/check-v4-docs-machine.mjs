import { archiveCharts, archiveOnly } from "../docs/src/v4/archive.js"
import assert from "node:assert/strict"
import { buildReportCard } from "./lib/v4-docs-report-card.mjs"
import { readFileSync } from "node:fs"
import { chartConfigurations, chartRedirects, playgroundLinks, playgroundRedirects, nativeGuides, pages, statusLabels } from "../docs/src/v4/catalog.js"

const origin = process.argv[2] ?? process.env.DOCS_ORIGIN
const frameExamples = JSON.parse(
  readFileSync(
    new URL(
      "../experiments/semiotic-4/target/docs-assets/chart-frames.json",
      import.meta.url
    ),
    "utf8"
  )
)
assert(
  origin,
  "Pass the handbook preview origin to check the served machine references"
)

async function readText(path) {
  const response = await fetch(new URL(path, origin))
  assert.equal(response.status, 200, path)
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/plain\b/i,
    path
  )
  return Buffer.from(await response.arrayBuffer())
}

const ratings = await fetch(new URL("/chart-report.json", origin))
assert.equal(ratings.status, 200)
assert.match(ratings.headers.get("content-type") ?? "", /^application\/json\b/i)
const report = await ratings.json()
assert.deepEqual(report, JSON.parse(JSON.stringify(buildReportCard(frameExamples))))

// Docs preparation has built the browser packages by this point. Verify the
// suggested imports through each manifest, independently of the gallery labels.
const hosts = new Map()
for (const folder of ["browser", "static-host", "layout-feed"]) {
  const root = new URL("../experiments/semiotic-4/packages/" + folder + "/", import.meta.url)
  // Dashboard tarballs ship the host's compiled tree under the pilot manifest.
  const file = folder === "layout-feed" ? "package.json"
    : "../dashboard/" + (folder === "browser" ? "scatter-host" : folder) + "/package.json"
  const manifest = JSON.parse(readFileSync(new URL(file, root), "utf8"))
  hosts.set(manifest.name, await import(new URL(manifest.exports["."].import, root)))
}
for (const { migrations } of report.charts) {
  for (const { name, action, module, api } of migrations) {
    if (action === "request" || action === "prepare") {
      assert.equal(typeof hosts.get(module)?.[api], "function", name + " needs " + api + " from " + module)
    }
  }
}

for (const name of ["llms.txt", "llms-full.txt"]) {
  const archive = await readText("/v3/" + name)
  const original = readFileSync(
    new URL("../docs/public/" + name, import.meta.url)
  )
  assert.deepEqual(archive, original, "Archived v3 bytes differ at " + name)

  const text = (await readText("/" + name)).toString("utf8")
  assert.match(text, /^# Semiotic 4 handbook$/m)
  for (const tool of archiveCharts.keys()) assert(!text.includes(tool), "Archived tool in " + name + ": " + tool)
  for (const path of archiveOnly) assert(!text.includes("](" + path + ")"), "Archived route in " + name + ": " + path)
  assert(text.includes("](/chart-report.json)"))
  assert(
    text.includes("](/v3/llms.txt)") && text.includes("](/v3/llms-full.txt)")
  )
  const entries = new Map()
  for (const line of text.split("\n")) {
    const path = line.match(/^- \[.+?\]\((\/[^)]+)\) — /)?.[1]
    if (path) entries.set(path, line)
  }
  for (const alias of Object.keys({ ...chartRedirects, ...playgroundRedirects })) {
    assert(!entries.has(alias), `Duplicated chart entry at ${alias}`)
  }
  for (const { path, support } of pages) {
    const entry = entries.get(path)
    assert(entry, `Missing ${path} in ${name}`)
    for (const [label, href] of playgroundLinks[path] ?? []) assert(entry.includes(`[${label}](${href})`))
    if (support?.related) {
      const { label, href } = support.related
      assert(entry.includes(`[${label}](${href})`), `Missing related guide for ${path} in ${name}`)
    }
    for (const field of [
      support && statusLabels[support.status],
      support?.available,
      support?.remaining
    ]) {
      if (field)
        assert(entry.includes(field), `Missing "${field}" at ${name}#${path}`)
    }
    for (const [href, profile] of chartConfigurations(frameExamples, path)) {
      if (profile.title) assert(entry.includes(`[${profile.title}](${href})`))
      assert(
        entry.includes(profile.reading),
        `Missing example reading at ${path}`
      )
      for (const { frame, layers } of profile.matches) {
        assert(
          entry.includes(`${frame} (${layers.join(", ")})`),
          `Missing frame witnesses at ${path}`
        )
      }
    }
  }
  if (name === "llms-full.txt") {
    for (const { path, source } of nativeGuides) {
      const heading = readFileSync(
        new URL("../" + source, import.meta.url),
        "utf8"
      ).split("\n")[0]
      assert(
        text.includes(`in the handbook](${path})\n\n${heading}\n`),
        "Missing contract body: " + path
      )
    }
    assert(
      text.includes("[Wire contract](/v4/reference/live-scatter)"),
      "Unresolved relative contract link"
    )
  }
}
console.log(
  `Verified both v4 machine references cover ${pages.length} pages and ${nativeGuides.length} contracts, with both original v3 files preserved.`
)
