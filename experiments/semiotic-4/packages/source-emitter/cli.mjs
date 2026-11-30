#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { mkdir, open, readFile, rm, rmdir } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"

const usage = "semiotic4-emit <react|vue|angular> <request.json> --out <new-directory> [--static-bin <path>] [--scatter-bin <path>]"
const args = process.argv.slice(2)
const framework = args.shift()
const input = args.shift()
const fileNames = new Map([
  ["react", ["GeneratedChart.tsx"]],
  ["vue", ["GeneratedChart.vue"]],
  ["angular", ["generated-chart.component.ts", "generated-chart.component.html"]]
])

function parseFlags(args) {
  const flags = new Map()
  for (let i = 0; i < args.length; i += 2) {
    const [name, value] = args.slice(i, i + 2)
    if (!["--out", "--static-bin", "--scatter-bin"].includes(name) || !value || value.startsWith("--") || flags.has(name)) {
      throw Error(usage)
    }
    flags.set(name, value)
  }
  if (!fileNames.has(framework) || !input || !flags.get("--out")) throw Error(usage)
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
  let profile, chart, frame
  if (request?.version === 3 && ["line", "bar"].includes(request.chart)) {
    profile = "static"
    chart = request.chart
    frame = JSON.parse(render(flags.get("--static-bin") ?? "semiotic4-static", "frame", bytes))
  } else if (request?.version === 2) {
    profile = "scatter"
    chart = "scatter"
    const binary = flags.get("--scatter-bin") ?? "semiotic4-scatter"
    frame = scatterFallback(JSON.parse(render(binary, "scene", bytes)), render(binary, "svg", bytes).trimEnd())
  } else {
    throw Error("Expected a version 3 line/bar request or a version 2 scatter request")
  }
  const files = new Map([
    ["request.json", JSON.stringify(request, null, 2) + "\n"],
    ["fallback.json", JSON.stringify(frame, null, 2) + "\n"]
  ])
  const templates = fileNames.get(framework)
  for (const filename of profile === "scatter" ? [...templates, "fallback.ts"] : templates) {
    const template = new URL("./templates/" + profile + "/" + filename, import.meta.url)
    files.set(filename, (await readFile(template, "utf8")).replaceAll("GENERATED_CHART_KIND", chart))
  }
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
