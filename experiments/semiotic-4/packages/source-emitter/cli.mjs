#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { mkdir, open, readFile, rm, rmdir } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { createHash } from "node:crypto"
import { describeIntegration, initialHTML, lineBarFallback, pointFallback } from "./delivery.mjs"

const usage = "semiotic4-emit <react|vue|angular|vanilla> <request.json> --out <new-directory> [--profile static|snapshot|dynamic] [--static-bin <path>] [--scatter-bin <path>]"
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
    if (!["--out", "--profile", "--static-bin", "--scatter-bin"].includes(name) || !value || value.startsWith("--") || flags.has(name)) {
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
    return execFileSync(binary, [mode], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 })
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
  const request = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
  const profile = flags.get("--profile") ?? "dynamic"
  const binary = flags.get("--scatter-bin") ?? "semiotic4-scatter"
  const files = new Map()
  const json = (name, value) => files.set(name, JSON.stringify(value, null, 2) + "\n")
  let chart, fallback, dynamicFrame, asset, snapshotId
  if (profile === "snapshot") {
    // Keep the exact wire bytes returned by the native compiler. Re-encoding
    // JSON can change numeric spellings and invalidate its content digest.
    const compiled = render(binary, "compile", bytes)
    const artifact = JSON.parse(compiled)
    chart = "scatter"
    const { semantics, manifest } = artifact.payload
    fallback = pointFallback(semantics.rows, render(binary, "compile-svg", bytes).trimEnd(), semantics.labels)
    asset = "snapshot-" + createHash("sha256").update(compiled).digest("hex") + ".json"
    files.set(asset, compiled)
    snapshotId = manifest.source.snapshotId
    json("delivery.json", { asset, artifactId: artifact.artifactId, snapshotId })
  } else if (request?.version === 3 && ["line", "bar"].includes(request.chart)) {
    chart = request.chart
    dynamicFrame = JSON.parse(render(flags.get("--static-bin") ?? "semiotic4-static", "frame", bytes))
    fallback = lineBarFallback(dynamicFrame)
  } else if (request?.version === 2) {
    chart = "scatter"
    fallback = scatterFallback(JSON.parse(render(binary, "scene", bytes)), render(binary, "svg", bytes).trimEnd())
    dynamicFrame = fallback
  } else {
    throw Error("Expected a version 3 line/bar request or version 2 scatter request")
  }
  if (profile === "dynamic") json("request.json", request)
  json("fallback.json", profile === "dynamic" && framework !== "vanilla" ? dynamicFrame : fallback)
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
