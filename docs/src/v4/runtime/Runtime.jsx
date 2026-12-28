import bookBagSource from "./bookBag.js?raw"
import React from "react"
import { Link, useLocation, useNavigate } from "../routing.jsx"
import "./runtime.css"

export const live = {
  javascript: "JavaScript", react: "React", vue: "Vue", angular: "Angular",
  svelte: "Svelte", elements: "Web Components"
}
export const native = { python: "Python", rust: "Rust", node: "Node.js", mcp: "MCP" }
const explanations = {
  python: "Python’s notebook display hook returned these SVGs.",
  rust: "The Rust command-line tools returned these SVGs and their evidence.",
  node: "The Node.js bounded renderer returned these SVGs.",
  mcp: "The developer MCP renderChart handler returned these SVGs."
}

export function useRuntime(browser = true, snapshot = true) {
  const location = useLocation()
  const navigate = useNavigate()
  const options = { ...(browser && live), ...(snapshot && native) }
  const query = new URLSearchParams(location.search)
  let selected = query.get("runtime")
  if (!selected) {
    try { selected = sessionStorage.getItem("handbook-runtime") } catch { /* Private browsing */ }
  }
  const runtime = Object.hasOwn(options, selected) ? selected : Object.keys(options)[0]
  function select(value) {
    try { sessionStorage.setItem("handbook-runtime", value) } catch { /* URL still works */ }
    query.set("runtime", value)
    navigate({ pathname: location.pathname, search: query.toString(), hash: location.hash }, { replace: true, preventScrollReset: true })
  }
  return { runtime, options, select, isLive: Object.hasOwn(live, runtime) }
}

export function RuntimeTabs({ choice, compact = false }) {
  const { runtime, options, select, isLive } = choice
  return <>
    <div className="rt-tabs" role="group" aria-label="Rendering environment">
      {Object.entries(options).map(([key, name]) => (
        <button type="button" key={key} aria-pressed={runtime === key}
          data-runtime={key} onClick={() => select(key)}>{name}</button>
      ))}
    </div>
    <p className="rt-caption">
      <strong>{isLive ? "Live" : "Build-time render"} · {options[runtime]}</strong>
      {!compact && (isLive ? " The chart hosts run in your browser."
        : " " + explanations[runtime] + " The handbook checks all four native outputs for agreement.")}
    </p>
  </>
}

export function NativeImage({ image, alt }) {
  const label = alt || image.label
  const reading = image.transfers === undefined ? image.marks + " marks"
    : image.marks + " active stations and " + image.transfers + " timed transfers"
  return <><img className="rt-svg" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(image.svg)}
    alt={label + " · " + reading} />
    {image.table && <details className="rt-readings">
      <summary>Read the values</summary>
      <table><caption>{label}</caption>
        <thead><tr>{image.table.columns.map((name, i) => <th scope="col" key={i}>{name}</th>)}</tr></thead>
        <tbody>{image.table.rows.map(([name, ...cells], index) => (
          <tr key={index}><th scope="row">{name}</th>{cells.map((value, i) => <td key={i}>{value ?? "—"}</td>)}</tr>
        ))}</tbody>
      </table>
    </details>}
  </>
}

function example(runtime, spec, component, request) {
  const entry = spec?.entry ?? "charts"
  const host = entry === "charts" ? "chart-feeds" : entry === "scatterplot" ? "scatter-host" : "static-host"
  const name = runtime === "angular" && entry === "static" ? "StaticChartComponent" : spec?.component
  const mount = spec?.mount
  const tag = "semiotic-" + spec?.kind
  const engine = request.kind ? "network" : component === "Scatterplot" ? "scatter" : "static"
  switch (runtime) {
    case "rust":
      return `use semiotic4_${engine}::render_chart;

fn main() -> Result<(), String> {
    let input = std::fs::read("request.json").map_err(|e| e.to_string())?;
    let chart = render_chart(&input)?;
    println!("{}", chart.svg);
    Ok(())
}`
    case "python":
      return `import json
from semiotic_native import render

with open("request.json") as f:
    chart = render(json.load(f))
chart`
    case "node":
      return `import { createBoundedRenderer } from "semiotic/server/node"
import { readFile } from "node:fs/promises"

const renderer = createBoundedRenderer({ nativeBinary: process.env.SEMIOTIC_${engine.toUpperCase()}_BINARY })
try {
  const result = await renderer.native(await readFile("request.json", "utf8"))
  console.log(result.svg)
} finally {
  await renderer.close()
}`
    case "mcp": return JSON.stringify({ component, nativeSource: request }, null, 2)
    case "javascript":
      return `import { ${mount} } from "@semiotic-experiment/${host}"

export async function draw(element, request) {
  const chart = await ${mount}(element, request)
  return () => chart.dispose()
}`
    case "react":
      return `import { ${name} } from "@semiotic-experiment/scatter-react/${entry}"

export const Preview = ({ request }) => <${name} request={request} />`
    case "vue":
      return `<script setup>
import { ${name} } from "@semiotic-experiment/scatter-vue/${entry}"
defineProps(["request"])
</script>
<template><${name} :request="request" /></template>`
    case "angular":
      return `import { Component, input } from "@angular/core"
import { ${name} } from "@semiotic-experiment/scatter-angular/${entry}"

@Component({
  selector: "chart-preview",
  standalone: true,
  imports: [${name}],
  template: '<${tag} [request]="request()"></${tag}>'
})
export class Preview {
  readonly request = input.required<ReturnType<${name}["request"]>>()
}`
    case "svelte":
      return `<script>
  import { chartAction } from "@semiotic-experiment/dom-adapters/svelte"
  import { ${mount} } from "@semiotic-experiment/${host}"
  let { request } = $props()
  const chart = chartAction(${mount})
</script>
<div use:chart={{ request }}></div>`
    case "elements":
      return `import { defineChartElement } from "@semiotic-experiment/dom-adapters/web-components"
import { ${mount} } from "@semiotic-experiment/${host}"

defineChartElement("${tag}", ${mount})
const chart = document.createElement("${tag}")
chart.config = { request }
element.append(chart)`
    default: throw Error("Unknown rendering environment " + runtime)
  }
}

export function Recipe({ choice, spec, component, request, image }) {
  const { options, runtime, isLive } = choice
  const json = JSON.stringify(request, null, 2)
  return <details className="rt-recipe">
    <summary>{options[runtime]} · {component} · Code and data</summary>
    <p>{isLive ? "Use this request with the experimental packages built from this checkout." :
      runtime === "mcp" ? "Send these arguments to renderChart on a developer server with native rendering enabled." :
      "Use the tools built from this checkout and save the input as request.json."}{" "}
      <Link to={isLive ? "/v4/reference/adapters" : "/v4/reference/native-delivery"}>{isLive ? "Adapter guide" : "Native setup"}</Link></p>
    {runtime === "rust" && <p>These snapshots use the Rust CLI. The equivalent in-process call is shown below.</p>}
    {isLive && spec.prepare && <>
      <p>Save the data below as <code>input.json</code>. Prepare the request in JavaScript before passing it to the chart.</p>
      <pre><code>{`import { ${spec.prepare} } from "@semiotic-experiment/chart-feeds"
import input from "./input.json" with { type: "json" }

const { request } = ${spec.prepare}(input)${spec.prepare === "dropView" ? "\n\n" + bookBagSource + "\nrequest.mark = bookBag" : ""}`}</code></pre>
    </>}
    <pre><code>{example(runtime, spec, component, request)}</code></pre>
    <a href={"data:application/json;charset=utf-8," + encodeURIComponent(json)} download={isLive && spec.prepare ? "input.json" : "request.json"}>Download {isLive && spec.prepare ? "input.json" : "request.json"}</a>
    {runtime === "mcp" && <> · <a href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify({ component, nativeSource: request }))} download="renderChart.json">Download MCP arguments</a></>}
    {image && <> · <a href={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(image.svg)} download={component + ".svg"}>Save SVG</a></>}
    {runtime !== "mcp" && <pre><code>{json}</code></pre>}
  </details>
}
