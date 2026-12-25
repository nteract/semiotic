import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { staticFallback } from "@semiotic/static-host"

// Serve the published module trees intact so each host locates its own WASM.
await mkdir("plain", { recursive: true })
const imports = {}
for (const name of ["static-host", "scatter-host"]) {
  const entry = new URL(import.meta.resolve("@semiotic/" + name))
  await cp(new URL(".", entry), "plain/" + name, { recursive: true })
  imports["@semiotic/" + name] = "./" + name + "/" + entry.pathname.split("/").at(-1)
}
// Both hosts import the package they share by name: one more tree, mapped as a prefix.
await cp(new URL(".", import.meta.resolve("@semiotic/host-core/animation.js")), "plain/host-core", { recursive: true })
imports["@semiotic/host-core/"] = "./host-core/"
for (const file of ["demo.css", "plain.mjs", "live.mjs", "profile.mjs", "run-profile.mjs"]) await cp(file, "plain/" + file)
await cp("public", "plain", { recursive: true })
const reports = await readFile("reports.json", "utf8")
const [initial] = JSON.parse(reports)
const text = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;")
function section(id, frame) {
  const { title, image, columns, rows, caption } = frame
  return `<section id="${id}"><div data-static-fallback>
    <img alt="${text(title)}" src="${text(image)}" style="max-width:100%">
    <table><caption>${text(caption ?? title)}</caption>
      <thead><tr>${columns.map(label => `<th scope="col">${text(label)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(row => `<tr>${(row.cells ?? row).map(value => `<td>${text(value)}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div><div class="interactive" data-static-live inert></div></section>`
}

await writeFile("plain/index.html", `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Regional orders</title><link rel="stylesheet" href="./demo.css">
<script type="importmap">${JSON.stringify({ imports })}</script>
<script type="application/json" id="reports">${reports.replaceAll("<", "\\u003c")}</script>
<main><h1>Regional orders</h1><p>March 1–4, 2026 · UTC · USD</p>
<p>Excluded until posted — ${text(initial.pending.join(", "))}</p>
<button id="correct" disabled>Correct refund</button>
<p role="alert" hidden>Interactive report unavailable. Showing the last complete report.</p>
<button id="retry" hidden>Retry interactive report</button>
<p id="refund" aria-live="polite">${text(initial.refund)}</p>
${section("daily", staticFallback(initial.daily.fallback))}
${section("regional", staticFallback(initial.regional.fallback))}
<p id="selection" aria-live="polite"></p>
<a download="regional-totals.svg" href="${text(staticFallback(initial.regional.fallback).image)}">Save regional totals with order IDs</a>
${section("posted", initial.posted.fallback)}
</main><script type="module" src="./plain.mjs"></script></html>`)

// This separate page lets a facilitator measure real device memory without
// developer tools on the participant's page or any remote telemetry.
await writeFile("plain/profile.html", `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Measure report replacement</title>
<script type="importmap">${JSON.stringify({ imports })}</script>
<style>body{font:1rem/1.5 system-ui;margin:1rem auto;max-width:56rem;padding:0 1rem}
button{font:inherit;padding:.6rem 1rem}main{overflow:auto}</style>
<h1>Measure report replacement</h1>
<p>Start the device profiler. Watch for the second copy of the report during each swap.
Record the peak and the sampling method separately. Reload for a fresh run.</p>
<button disabled>Start six replacements</button>
<p role="status">Loading chart packages…</p><main></main>
<script type="module" src="./run-profile.mjs"></script></html>`)
