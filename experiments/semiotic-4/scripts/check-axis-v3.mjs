import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { mkdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const [reference] = process.argv.slice(2)
if (!reference) throw new Error("Usage: node scripts/check-axis-v3.mjs <v3-reference-installation>")
const release = createRequire(resolve(reference, "package.json"))
const version = release("semiotic/package.json").version
assert.equal(version, "3.15.1")
const { renderChartWithEvidence } = release("semiotic/server")
const labels = Array.from({ length: 11 }, (_, i) => i * 10)
const format = value => value === 40 ? "A long threshold label" : String(value)
const config = {
  data: labels.map((x, i) => ({ x, y: i + 1 })), xAccessor: "x", yAccessor: "y",
  height: 300, margin: { left: 50, right: 50, top: 40, bottom: 50 },
  frameProps: { axes: [
    { orient: "bottom", tickValues: labels, tickAnchor: "edges", autoRotate: false, tickFormat: format },
    { orient: "left", visible: false }
  ] }
}
function render(width) {
  const r = renderChartWithEvidence("LineChart", { ...config, width })
  assert.equal(r.evidence.status, "ok")
  assert.equal(r.evidence.markCountByType.line, 1)
  return r.svg
}

const playwright = createRequire(import.meta.url)("playwright")
const browser = await playwright[process.env.AXIS_BROWSER ?? "chromium"].launch()
try {
  const page = await browser.newPage()
  // A wider second rendering obtains the exact text and styling of every
  // candidate from the released renderer, including its two endpoint anchors.
  const releasedSvg = render(500)
  await page.setContent('<div id="narrow">' + releasedSvg + '</div><div id="wide">' + render(2800) + '</div>')
  const measurements = await page.evaluate(() => {
    function read(id) {
      const axis = document.querySelector("#" + id + " g[data-orient=bottom]")
      const span = Number(axis.querySelector(":scope > line").getAttribute("x2"))
      const labels = Array.from(axis.querySelectorAll("g > text")).map(t => {
        const { x, width } = t.getBBox()
        const pixel = t.parentNode.transform.baseVal.consolidate().matrix.e
        return { text: t.textContent, pixel, left: x, right: x + width }
      })
      return { span, labels }
    }
    return { legacy: read("narrow"), source: read("wide") }
  })
  const { source, legacy } = measurements
  assert.equal(legacy.span, 400)
  assert.deepEqual(source.labels.map(d => d.text), labels.map(format))
  const atWidth = source.labels.map(d => ({ ...d, pixel: d.pixel * legacy.span / source.span }))
  const request = { gap: 8 * 64, plans: [{ penalty: 0, labels: atWidth.map((d, i) => ({
    start: Math.floor((d.pixel + d.left) * 64), end: Math.ceil((d.pixel + d.right) * 64), weight: 1,
    required: [0, 40, 100].includes(labels[i])
  })) }] }
  const binary = fileURLToPath(new URL("../target/release/semiotic4-static", import.meta.url))
  const result = JSON.parse(execFileSync(binary, ["axis-labels"], { input: JSON.stringify(request), encoding: "utf8" }))
  const selected = result.selected.map(i => atWidth[i])
  const quality = shown => {
    let overlaps = 0, gapViolations = 0
    for (let i = 0; i < shown.length; i++) {
      for (let j = i + 1; j < shown.length; j++) {
        const gap = shown[j].pixel + shown[j].left - shown[i].pixel - shown[i].right
        if (gap < 0) overlaps++
        if (gap < 8) gapViolations++
      }
    }
    return { shown: shown.length, overlaps, gapViolations, labels: shown.map(d => d.text) }
  }
  const old = quality(legacy.labels)
  const optimized = quality(selected)
  assert.equal(old.overlaps, 0)
  assert.equal(optimized.gapViolations, 0)
  assert.ok(optimized.shown > old.shown)
  for (const text of [format(0), format(40), format(100)]) {
    assert.ok(old.labels.includes(text) && optimized.labels.includes(text))
  }
  // Render the measurements' winning labels in the narrow SVG using the
  // released text elements. Re-read their actual positions and distances.
  const painted = await page.evaluate(({ shift, selected }) => {
    const target = document.querySelector("#narrow g[data-orient=bottom]")
    const all = document.querySelectorAll("#wide g[data-orient=bottom] > g")
    target.querySelectorAll(":scope > g").forEach(t => t.remove())
    return selected.map(i => {
      const group = all[i].cloneNode(true)
      const transform = group.transform.baseVal.consolidate().matrix
      group.setAttribute("transform", "translate(" + (shift * transform.e) + "," + transform.f + ")")
      target.append(group)
      const t = group.querySelector("text")
      const box = t.getBoundingClientRect()
      return { text: t.textContent, left: box.left, right: box.right }
    })
  }, { shift: legacy.span / source.span, selected: result.selected })
  assert.deepEqual(painted.map(x => x.text), optimized.labels)
  for (let i = 1; i < painted.length; i++) assert.ok(painted[i].left - painted[i - 1].right >= 8 - .001)
  const optimizedSvg = await page.locator("#narrow > svg").evaluate(el => el.outerHTML)
  const out = new URL("../target/axis-labels-v3-comparison.html", import.meta.url)
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Axis tick labels in Semiotic 3.15.1 and v4</title>
<style>
*{box-sizing:border-box}body{font:16px/1.5 system-ui,sans-serif;color:#18322f;background:#f4f5ef;margin:0}
main{max-width:1200px;margin:auto;padding:clamp(18px,4vw,56px)}h1,h2,p{margin:0 0 12px}h1{font-size:clamp(1.9rem,5vw,3rem);line-height:1.12;letter-spacing:-.04em}
p{max-width:80ch}section{display:flex;gap:18px;flex-wrap:wrap;margin:26px 0}figure{margin:0;background:white;border:1px solid #c4d1c7;border-radius:6px;padding:12px;min-width:0;max-width:100%}
figure svg{display:block;width:500px;max-width:100%;height:auto}figcaption{font-weight:700;margin:3px 4px}li{padding-bottom:5px}a{color:#205a50}
</style></head><body><main>
<h1>One long tick label on a 400-pixel axis</h1>
<p>Eleven equally spaced ticks were requested. The endpoints and the long label at 40 must stay. Every other retained label earns one point and the requested gap is eight pixels.</p>
<section aria-label="Rendered comparison"><figure><figcaption>Semiotic 3.15.1 · ${old.shown} labels</figcaption>${releasedSvg}</figure>
<figure><figcaption>Optimal subset · ${optimized.shown} labels</figcaption>${optimizedSvg}</figure></section>
<h2>Reading the comparison</h2>
<p>The published LineChart produced the first SVG. The second uses the same chart and the released renderer’s own text elements, measured in this browser. The solver selected the second set from all eleven candidates at their original positions.</p>
<ul><li>Both drawings retain the threshold and endpoints, with zero pairs violating the eight-pixel gap at the original size.</li><li>For these horizontal, endpoint-anchored labels, every legal subset has at most ${optimized.shown} labels. A different font or width changes the measured problem.</li></ul>
</main></body></html>`
  await writeFile(out, html)
  const measured = new URL("../target/axis-measured/", import.meta.url)
  await mkdir(measured, { recursive: true })
  await Promise.all([["request", request], ["result", result]].map(([kind, data]) =>
    writeFile(new URL("v3-" + kind + ".json", measured), JSON.stringify(data) + "\n")))
  console.log(JSON.stringify({ version, width: legacy.span, gap: 8, released: old, optimized }))
} finally { await browser.close() }
