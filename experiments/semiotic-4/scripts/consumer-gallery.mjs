import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { consumerCases } from "./native-chart-requests.mjs"
import { gallery, liveKinds, nativeName } from "./gallery-requests.mjs"
import { serve } from "./serve-consumer.mjs"

// The linked matrix uses a gutter and scales to the histogram edges. The
// native solver tiles the plot and scales to the data. Check every position
// against its own geometry before comparing the remaining table verbatim.
function matrixReadings(table, { data, plot }, linked) {
  const gap = linked ? 8 : 0, inset = linked ? 12 : 2
  const size = span => (span - gap * (data.series.length - 1)) / data.series.length
  const width = size(plot.width), height = size(plot.height)
  const fraction = (field, value) => {
    const values = data.rows.map(row => row.values[data.series.indexOf(field)])
    const low = Math.min(...values), span = Math.max(...values) - low
    // This fixture has eight equal steps and a final bin for the maximum.
    return (value - low) / (linked ? span * 9 / 8 : span)
  }
  const rows = table.rows.map(row => {
    const [x, y, id] = JSON.parse(row.id)
    const source = data.rows.find(point => point.id === id)
    const col = data.series.indexOf(x), line = data.series.indexOf(y)
    assert.deepEqual(row.cells, [source.values[col], source.values[line]])
    const px = col * (width + gap) + inset + fraction(x, row.cells[0]) * (width - 2 * inset)
    const py = line * (height + gap) + height - inset - fraction(y, row.cells[1]) * (height - 2 * inset)
    const { x: left, y: top, ...shape } = row.shape
    assert.ok(Math.abs(left - px) < 1e-8 && Math.abs(top - py) < 1e-8, row.id + " matrix coordinates")
    return { ...row, shape }
  })
  return { ...table, rows }
}

// Generate real template bindings so a missing export, selector or event breaks
// the consumer. The two custom charts also compile real accessor callbacks.
export async function writeGallery(app, framework) {
  const angular = framework === "angular"
  const names = gallery.map(c => angular && c.entry === "static" ? "StaticChartComponent" : c.component)
  const common = [...new Set(gallery.map(c => c.entry))].map(entry =>
    'import { ' + names.filter((_, i) => gallery[i].entry === entry).join(", ") +
    ' } from "@semiotic-experiment/scatter-' + framework + '/' + entry + '"').join("\n") + `
const requests = JSON.parse(${JSON.stringify(JSON.stringify(gallery.map(c => c.request)))})
import type { FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
interface Branch { id: string }
interface Route { id: string; source: string; target: string; value: number }
interface Sale { id: string; x: number; y: number }
const networkRequest = {
  data: requests[${gallery.findIndex(c => c.kind === "network")}].data as { nodes: Branch[]; edges: Route[] },
  id: node => node.id, source: route => route.source, target: route => route.target, value: route => route.value,
} satisfies NonNullable<FeedChartInputs<"network", Branch, Route>["request"]>
const plotRequest = {
  data: requests[${gallery.findIndex(c => c.kind === "plot")}].data as Sale[],
  x: row => row.x, y: row => row.y,
} satisfies NonNullable<FeedChartInputs<"plot", Sale>["request"]>
const units = (count: number) => count + " units"
const books = (count: number) => count + " books"
const formats = [{ y: units, value: units }, { y: books, value: books }]
function changed(index: number, chart: unknown) {
  const charts = (window as Window & { charts?: Map<number, unknown> }).charts ??= new Map()
  if (chart) charts.set(index, chart)
  else charts.delete(index)
}
`
  const tags = gallery.map(({ kind, component }, i) => {
    if (kind === "plot" || kind === "network") {
      const request = kind + "Request"
      if (angular) return `<semiotic-${kind} renderer="svg" [request]="${request}" [format]="formats[unit()]" (chartChange)="changed(${i}, $event)" />`
      if (framework === "vue") return `<${component} renderer="svg" :request="${request}" :format="formats[unit]" @chart-change="changed(${i}, $event)" />`
      return `<${component} renderer="svg" request={${request}} format={formats[unit]} onChartChange={chart => changed(${i}, chart)} />`
    }
    if (angular) return `<semiotic-${kind} [request]="requests[${i}]" (chartChange)="changed(${i}, $event)" />`
    if (framework === "vue") return `<${component} :request="requests[${i}]" @chart-change="changed(${i}, $event)" />`
    return `<${component} request={requests[${i}]} onChartChange={chart => changed(${i}, chart)} />`
  }).map((tag, i) => `<section data-case="${i}">${tag}</section>`).join("\n")
  // Keep Angular's compiler from inferring a union of all 55 component
  // signatures in one expression. Each component still has a typed binding.
  if (angular) return writeFile(join(app, "app.ts"), `${common}
import { Component, signal, type Type } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
export const appConfig = { providers: [provideClientHydration()] }
@Component({ selector: "trips-app", standalone: true, imports: [${names.map(name => name + " as Type<unknown>").join(", ")}],
  template: \`<button (click)="unit.set(1)">Books</button><button (click)="visible.set(false)">Remove</button>@if (visible()) { ${tags} }\` })
export class App {
  readonly networkRequest = networkRequest
  readonly plotRequest = plotRequest
  readonly unit = signal(0)
  readonly formats = formats
  readonly visible = signal(true)
  readonly requests = requests
  readonly changed = changed
}`)
  if (framework === "vue") return writeFile(join(app, "App.vue"), `<script setup lang="ts">
${common}
import { ref } from "vue"
const unit = ref(0)
const visible = ref(true)
</script>
<template><button @click="unit = 1">Books</button><button @click="visible = false">Remove</button><main v-if="visible">${tags}</main></template>`)
  return writeFile(join(app, "App.tsx"), `${common}
import { useState } from "react"
export function App() {
  const [unit, setUnit] = useState(0)
  const [visible, show] = useState(true)
  return <><button onClick={() => setUnit(1)}>Books</button><button onClick={() => show(false)}>Remove</button>{visible && <main>${tags}</main>}</>
}`)
}

// A retained framework handle must also remove yesterday's arrow when the
// next path doubles back, has a gap or is too crowded to mark responsibly.
async function checkDirections(page, experiment) {
  const binary = join(experiment, "target/release/semiotic4-static")
  const paths = consumerCases.filter(c => c.status).map(sample => {
    const { input, component, status } = sample
    const frame = JSON.parse(execFileSync(binary, ["evidence"], { input: JSON.stringify(input) }))
    assert.equal(frame.evidence.direction.status, status, sample.name)
    const index = gallery.findIndex(c => nativeName(c.component) === component)
    return { ...sample, index, svg: frame.svg }
  })
  await page.evaluate(async paths => {
    for (const { index, name, input, status, svg } of paths) {
      const { version, chart, rows, ...options } = input
      const owner = window.charts.get(index)
      const root = document.querySelector('[data-case="' + index + '"]')
      // An update is laid over the last path, so its look is cleared unless this one states it.
      await owner.update({ theme: undefined, styleRules: undefined, ...options, data: rows, animation: false })
      const expected = new DOMParser().parseFromString(svg, "image/svg+xml").querySelector('[data-layer="path-direction"]')
      const visible = root.querySelector('[data-annotation-id="path-direction"]')
      const count = status === "shown" ? 1 : 0
      if (Number(Boolean(visible)) !== count || (await owner.annotationScene()).annotations.length !== count ||
          visible?.getAttribute("aria-label") !== expected?.getAttribute("aria-label") ||
          root.querySelector('[data-layer="path-direction"]')) throw Error(name + " stale or missing direction")
      if (!visible) continue
      if (expected.matches("path")) {
        const arrow = visible.querySelector("path")
        const coordinates = path => path.getAttribute("d").match(/[-+.\de]+/g).map(Number)
        if (!arrow || arrow.getAttribute("fill") !== "#ffffff" || coordinates(arrow).length !== 14 ||
          coordinates(expected).some((x, i) => !(Math.abs(coordinates(arrow)[i] - x) < 0.01)))
          throw Error(name + " incomplete or displaced filled arrow")
        continue
      }
      const wings = visible.querySelectorAll("line")
      const native = expected.querySelectorAll("line")
      if (wings.length !== 2 || native.length !== 2) throw Error(name + " incomplete arrow")
      for (let i = 0; i < 2; i++) {
        for (const attr of ["x1", "y1", "x2", "y2"]) {
          const delta = Number(wings[i].getAttribute(attr)) - Number(native[i].getAttribute(attr))
          if (!(Math.abs(delta) < 0.01)) throw Error(name + " displaced " + attr)
        }
      }
    }
  }, paths)
  return paths.length
}

export async function checkGallery(browser, directory, framework, experiment) {
  const server = await serve(directory)
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  page.on("console", msg => {
    if (["warning", "error"].includes(msg.type()) && /hydration|NG05\d{2}/i.test(msg.text())) errors.push(msg.text())
  })
  try {
    await page.goto(server.url)
    await page.waitForFunction(n => window.charts?.size === n, gallery.length)
    const custom = gallery.flatMap(({ kind }, i) => ["network", "plot"].includes(kind) ? [i] : [])
    for (const suffix of ["units", "books"]) {
      if (suffix === "books") {
        await page.getByRole("button", { name: "Books" }).click()
        // Allow Angular's scheduled change detection to deliver the inputs before the next reading.
        await page.waitForFunction(indices => indices.every(i => window.charts.get(i)?.toSVG().includes("books</title>")), custom, { timeout: 4000 })
      }
      for (const i of custom) {
        const section = page.locator('[data-case="' + i + '"]')
        const unchanged = await section.evaluate((element, index) => {
          if (!element.querySelector("svg [data-source-id]")) return false
          element.original ??= window.charts.get(index)
          return element.original === window.charts.get(index)
        }, i)
        assert.ok(unchanged, framework + " retained the SVG " + gallery[i].kind)
        await section.locator('[role="group"][tabindex="0"]').focus()
        await page.keyboard.press("Home")
        const reading = await section.getByRole("tooltip").innerText()
        assert.ok(reading.endsWith(suffix), framework + " " + gallery[i].kind + " expected " + suffix + " in " + reading)
        assert.ok(await page.evaluate(({ i, suffix }) => window.charts.get(i).toSVG().includes(suffix + "</title>"), { i, suffix }))
        await page.keyboard.press("Escape")
      }
    }
    const native = new Map(consumerCases.filter(c => c.component === c.name).map(c => [c.component, c]))
    let matched = 0
    // Keep one direct control beside the loaded gallery. A second full gallery
    // would keep twice the number of WASM memories live for the entire test.
    for (const [i, sample] of gallery.entries()) {
      const { kind, component } = sample
      const { scene, direct } = await page.evaluate(async ({ i, kind, entry, mount, request }) => {
        const feeds = await import("/feed-engine/charts.mjs")
        const statics = await import("/static-engine/index.js")
        const scatter = await import("/engine/index.js")
        const modules = { charts: feeds, static: statics, line: statics, scatterplot: scatter }
        const section = document.querySelector('[data-case="' + i + '"]')
        if (!section.querySelector("tbody tr") || !section.querySelector("canvas, svg"))
          throw Error(kind + " missing table or drawing")
        // Compare responsive record SVGs at their intrinsic viewBox size.
        const record = section.querySelector("[data-record-view] svg")
        if (record) section.style.width = record.viewBox.baseVal.width + "px"
        const scene = await window.charts.get(i).semanticScene()
        if (!scene.table.rows.length) throw Error(kind + " has no readings")
        const root = document.createElement("section")
        root.dataset.direct = i
        if (record) root.style.width = section.style.width
        section.after(root)
        const owner = await modules[entry][mount](root, request)
        await owner.ready
        window.direct = owner
        return { scene, direct: await owner.semanticScene() }
      }, { ...sample, i })
      const label = framework + " " + kind
      assert.deepEqual(scene.table, direct.table, label + " vs JavaScript")
      for (const key of ["case", "direct"]) {
        const section = page.locator('[data-' + key + '="' + i + '"]')
        const tip = section.getByRole("tooltip")
        // Matrix readings belong to individual panels. Focus the first
        // scatter panel represented in the semantic table, not its histogram.
        const panel = kind === "scatterplot-matrix" ? JSON.parse(scene.table.rows[0].id).slice(0, 2) : null
        const plot = panel ? section.locator("[data-panel='" + JSON.stringify(panel) + "']") : section
        await plot.locator('[tabindex="0"]').first().focus({ timeout: 3000 })
        await page.keyboard.press("Home")
        await tip.waitFor({ timeout: 3000 })
        const state = () => page.evaluate(({ key, i, panel }) => {
          const chart = key === "case" ? window.charts.get(i) : window.direct
          return (panel ? chart.cell(...panel) : chart).state()
        }, { key, i, panel })
        const { focused } = await state()
        assert(focused && scene.table.rows.some(row => row.id === (panel ? JSON.stringify([...panel, focused.id]) : focused.id)),
          label + " focus belongs to the table")
        assert((await tip.innerText()).trim(), label + " keyboard reading")
        await page.keyboard.press("Enter")
        assert.equal((await state()).selected?.id, focused.id, label)
        await page.keyboard.press("Escape")
        await tip.waitFor({ state: "hidden", timeout: 3000 })
      }
      if (liveKinds.includes(kind)) {
        const [wrapped, vanilla] = await page.evaluate(async ({ i, kind, request }) => {
          const row = kind === "network" ? { nodes: [{ id: "New" }], edges: [{ id: "nx", source: "North", target: "New", value: 1 }] } :
            kind === "plot" ? [{ id: "D", x: 2, y: 3 }] : kind === "waterfall" ? { id: "D", time: 2, value: 7 } : { id: "D", x: 2, y: 3 }
          return Promise.all(["case", "direct"].map(async key => {
            const owner = (key === "case" ? window.charts.get(i) : window.direct)
            const root = document.querySelector('[data-' + key + '="' + i + '"]')
            const table = root.querySelector("table")
            await owner.push(row)
            const updated = (await owner.semanticScene()).table
            if (owner.reset) await owner.reset(request.data)
            else await owner.setData(request.data)
            if (root.querySelector("table") !== table) throw Error(kind + " remounted its table")
            return { updated, restored: (await owner.semanticScene()).table }
          }))
        }, { i, kind, request: gallery[i].request })
        assert.deepEqual(wrapped, vanilla, label + " updated vs JavaScript")
        assert.notDeepEqual(wrapped.updated, scene.table, label + " push")
        assert.deepEqual(wrapped.restored, scene.table, label + " replace")
      }
      await page.evaluate(() => {
        window.direct.dispose()
        window.direct = null
        document.querySelector("[data-direct]").remove()
      })
      const reference = native.get(nativeName(component))
      // The native process table lists lane anchors. The mounted one lists transfers and their times.
      if (!reference || nativeName(component) === "ProcessSankey") continue
      const binary = join(experiment, "target/release/semiotic4-" + reference.engine)
      const frame = JSON.parse(execFileSync(binary, ["evidence"], { input: JSON.stringify(reference.input) }))
      if (kind === "scatterplot-matrix") {
        assert.deepEqual(matrixReadings(scene.table, reference.input, true),
          matrixReadings(frame.semanticScene.table, reference.input, false), label + " vs native")
      } else assert.deepEqual(scene.table, frame.semanticScene.table, label + " vs native")
      matched++
    }
    const headless = Array.from(native.keys()).filter(name => !gallery.some(c => nativeName(c.component) === name))
    assert.deepEqual(headless, ["ForceDirectedGraph"])
    const directions = await checkDirections(page, experiment)
    await page.getByRole("button", { name: "Remove", exact: true }).click()
    await page.waitForFunction(() => window.charts.size === 0 && !document.querySelector("[data-case]"))
    assert.deepEqual(errors, [])
    console.log(framework + " matched all " + gallery.length + " JavaScript tables, " + matched + " native tables and " +
      directions + " direction cases, selected readings by keyboard and released every handle.")
  } catch (error) {
    console.error(framework, errors, await page.evaluate(cases => cases.filter((_, i) => !window.charts?.has(i)).map(c => c.kind), gallery))
    throw error
  } finally {
    await page.close()
    await server.close()
  }
}
