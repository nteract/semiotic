#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { mkdir, open, readFile, rm, rmdir } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { createHash } from "node:crypto"
import { describeIntegration, initialHTML, lineBarFallback, pointFallback } from "./delivery.mjs"

const usage = "semiotic4-emit <react|vue|angular|vanilla> <request.json> --out <new-directory> [--profile static|snapshot|dynamic] [--static-bin <path>] [--scatter-bin <path>] [--motion-bin <path>]"
const args = process.argv.slice(2)
const framework = args.shift()
const input = args.shift()
const fileNames = new Map([
  ["react", ["GeneratedChart.tsx"]],
  ["vue", ["GeneratedChart.vue"]],
  ["angular", ["generated-chart.component.ts", "generated-chart.component.html"]],
  ["vanilla", ["chart.js"]]
])

function parseFlags(args) {
  const flags = new Map()
  for (let i = 0; i < args.length; i += 2) {
    const [name, value] = args.slice(i, i + 2)
    if (!["--out", "--profile", "--static-bin", "--scatter-bin", "--motion-bin"].includes(name) || !value || value.startsWith("--") || flags.has(name)) {
      throw Error(usage)
    }
    flags.set(name, value)
  }
  if (!fileNames.has(framework) || !input || !flags.get("--out")) throw Error(usage)
  if (flags.has("--profile") && !["static", "snapshot", "dynamic"].includes(flags.get("--profile"))) throw Error(usage)
  return flags
}

function render(binary, mode, input) {
  try {
    return execFileSync(binary, mode ? [mode] : [], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 })
  } catch (error) {
    throw Error(error.stderr?.trim() || error.message)
  }
}

function scatterFallback(scene, svg) {
  const { title, accessibility } = scene.presentation
  const { columns, rowIds } = accessibility.table
  const rows = new Map(scene.rows.map(row => [row.id, row]))
  const sources = new Map(scene.sourceMap)
  return {
    title, image: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
    columns: columns.map(column => column.label),
    rows: rowIds.map(id => columns.map(({ field }) => String((field === "id" ? sources.get(id) : rows.get(id)[field]) ?? "Missing")))
  }
}

// Remove one optional presentation member while preserving all native lexemes,
// including escaped keys, duplicate native fields and decimal precision. The
// complete document has already passed JSON.parse before scanning its tokens.
function splitAnimation(text, authored) {
  if (!authored || !Object.hasOwn(authored, "animation")) return { request: authored, wire: text }
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|[[\]{},]/g
  let depth = 0, start = -1, end = -1, startOfMember = -1
  let first = true, atKey = false, found = false
  for (const token of text.matchAll(tokens)) {
    const value = token[0], index = token.index
    if (depth === 1 && atKey && value.startsWith('"')) {
      if (JSON.parse(value) === "animation") {
        if (found) throw Error("Duplicate animation option")
        found = true
        start = first ? index : startOfMember
      }
      atKey = false
    }
    if (depth === 1 && (value === "," || value === "}")) {
      if (found && end < 0) end = first && value === "," ? index + 1 : index
      first = false
      startOfMember = index
      atKey = true
    }
    if (value === "{" || value === "[") {
      depth++
      if (depth === 1) atKey = true
    } else if (value === "}" || value === "]") depth--
  }
  const { animation, ...request } = authored
  return { request, animation, wire: text.slice(0, start) + text.slice(end) }
}

async function emit() {
  const flags = parseFlags(args)
  const source = await open(input, "r")
  let bytes
  try {
    if ((await source.stat()).size > 4 * 1024 * 1024) throw Error("inputTooLarge")
    bytes = await source.readFile()
  } finally {
    await source.close()
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  const { request, animation, wire } = splitAnimation(text, JSON.parse(text))
  if (animation !== undefined) {
    render(flags.get("--motion-bin") ?? "motion-trace", null,
      JSON.stringify([{ op: "open", now: 0, reduced: false, animation, marks: [] }]))
  }
  const profile = flags.get("--profile") ?? "dynamic"
  const binary = flags.get("--scatter-bin") ?? "semiotic4-scatter"
  const files = new Map()
  const json = (name, value) => files.set(name, JSON.stringify(value, null, 2) + "\n")
  let chart, fallback, dynamicFrame, asset, snapshotId
  if (profile === "snapshot") {
    // Keep the exact wire bytes returned by the native compiler. Re-encoding
    // JSON can change numeric spellings and invalidate its content digest.
    const compiled = render(binary, "compile", wire)
    const artifact = JSON.parse(compiled)
    chart = "scatter"
    const { semantics, manifest } = artifact.payload
    fallback = pointFallback(semantics.rows, render(binary, "compile-svg", wire).trimEnd(), semantics.labels)
    asset = "snapshot-" + createHash("sha256").update(compiled).digest("hex") + ".json"
    files.set(asset, compiled)
    snapshotId = manifest.source.snapshotId
    json("delivery.json", { asset, artifactId: artifact.artifactId, snapshotId })
  } else if (request?.version === 4 && ["line", "bar"].includes(request.chart)) {
    chart = request.chart
    dynamicFrame = JSON.parse(render(flags.get("--static-bin") ?? "semiotic4-static", "frame", wire))
    fallback = lineBarFallback(dynamicFrame)
  } else if (request?.version === 3) {
    chart = "scatter"
    fallback = scatterFallback(JSON.parse(render(binary, "scene", wire)), render(binary, "svg", wire).trimEnd())
    dynamicFrame = fallback
  } else {
    throw Error("Expected a version 4 line/bar request or version 3 scatter request")
  }
  if (profile === "dynamic") {
    files.set("request.json", wire)
    json("animation.json", animation ?? false)
  }
  json("fallback.json", profile === "dynamic" && framework !== "vanilla" ? dynamicFrame : { alt: fallback.title, ...fallback })
  async function include(folder, filename) {
    const template = new URL("./templates/" + folder + "/" + filename, import.meta.url)
    files.set(filename, (await readFile(template, "utf8")).replaceAll("GENERATED_CHART_KIND", chart))
  }
  if (profile !== "dynamic" && framework !== "vanilla") {
    const filename = { react: "NativeFallback.tsx", vue: "NativeFallback.vue", angular: "native-fallback.ts" }[framework]
    await include("fallback", filename)
  }
  const folder = profile === "dynamic" ? (chart === "scatter" ? "scatter" : "static") : "delivery-" + profile
  for (const filename of fileNames.get(framework)) await include(folder, filename)
  if (profile === "dynamic" && chart === "scatter" && framework !== "vanilla") await include("scatter", "fallback.ts")
  if (framework === "vanilla") {
    files.set("index.html", initialHTML(fallback, profile, chart, snapshotId))
    await include("vanilla", "build.mjs")
    if (profile !== "static") files.set("client.js", 'import { mount } from "./chart.js"\nmount(document.getElementById("chart"))\n')
  }
  json("integration.json", describeIntegration(framework, profile, chart, asset, files.keys()))
  const out = resolve(flags.get("--out"))
  await mkdir(dirname(out), { recursive: true })
  await mkdir(out)
  const created = []
  try {
    for (const [name, content] of files) {
      const path = join(out, name)
      const file = await open(path, "wx")
      created.push(path)
      try { await file.writeFile(content) } finally { await file.close() }
    }
  } catch (error) {
    await Promise.all(created.map(path => rm(path, { force: true })))
    await rmdir(out)
    throw error
  }
}

try { await emit() } catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
