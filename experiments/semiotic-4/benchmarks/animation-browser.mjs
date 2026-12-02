import assert from "node:assert/strict"
import { arch, cpus, platform, release } from "node:os"
import { fileURLToPath } from "node:url"
import { withPackedBrowser } from "../scripts/packed-browser-consumer.mjs"

const tarball = process.argv[2] ?? fileURLToPath(new URL("../target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz", import.meta.url))
const modes = ["still", "moving", "system-reduced"]
const results = new Map(modes.map(mode => [mode, []]))
function percentile(sorted, fraction) { return Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(2)) }

await withPackedBrowser(tarball, async ({ page, browser, browserEngine }) => {
  for (let block = 0; block < modes.length; block++) {
    for (let i = 0; i < modes.length; i++) {
      const mode = modes[(i + block) % modes.length]
      await page.emulateMedia({ reducedMotion: mode === "system-reduced" ? "reduce" : "no-preference" })
      const samples = await page.evaluate(async mode => {
        const { mountScatter, loadScatterRuntime } = await import("@semiotic-experiment/scatter-host")
        const runtime = await loadScatterRuntime()
        const data = Array.from({ length: 1_000 }, (_, i) => row(i))
        function row(i) {
          const boundary = i < 1000 && i % 50 < 2 ? (i % 50) * 100 : null
          return { id: "point-" + i, x: boundary ?? 0.1 + ((37 * i) % 997) / 10,
            y: boundary ?? 0.1 + ((53 * i) % 991) / 10 }
        }
        const nextPaint = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
        if (document.visibilityState !== "visible" || matchMedia("(prefers-reduced-motion: reduce)").matches !== (mode === "system-reduced")) {
          throw Error("Expected a visible chart with the requested system motion preference")
        }
        const main = document.querySelector("#first")
        const chart = mountScatter(main, runtime, { version: 2, idType: "string", capacity: 1000,
          plot: { width: 640, height: 320 }, data }, { renderer: "svg",
          animation: mode === "still" ? false : { transition: { durationMs: 220, easing: "linear", enter: "fade", exit: "fade" } } })
        try {
          if (chart.animation) await chart.animation.ready
          await new Promise(done => setTimeout(done, 250))
          await nextPaint()
          const svg = main.querySelector("[data-scatter-plot] > svg")
          const samples = []
          for (let j = 0; j < 20; j++) {
            const datum = row(1000 + j)
            const start = performance.now()
            const receipt = chart.push(datum)
            await nextPaint()
            const duration = performance.now() - start
            const mark = svg.querySelector('circle[data-source-id="' + datum.id + '"]')
            const opacity = Number(mark?.getAttribute("opacity") ?? 1)
            if ("error" in receipt || chart.presentedRevision !== receipt.revision ||
              svg.getAttribute("data-source-revision") !== String(receipt.revision) || !mark || opacity <= 0 ||
              Number(mark.getAttribute("r")) <= 0 || (mode !== "moving" && opacity !== 1)) {
              throw Error("Missing committed visible mark for " + mode + " update " + j)
            }
            if (j >= 5) samples.push({ duration, intermediate: opacity < 1 })
          }
          if (main.querySelectorAll("tbody tr").length !== 1000) throw Error("Retention mismatch")
          return samples
        } finally { chart.dispose() }
      }, mode)
      results.get(mode).push(...samples)
    }
  }
  console.log(JSON.stringify({ browser: browserEngine + " " + browser.version(), os: platform() + " " + release(),
    arch: arch(), cpu: cpus()[0]?.model, renderer: "SVG", initialAndRetainedRows: 1000,
    proxy: "Synchronous single-row push through the second real requestAnimationFrame callback",
    modes: Object.fromEntries(Array.from(results, ([mode, rows]) => {
      assert.equal(rows.length, 45)
      const sorted = rows.map(row => row.duration).sort((a, b) => a - b)
      return [mode, { samples: rows.length, p50Ms: percentile(sorted, 0.5), p95Ms: percentile(sorted, 0.95),
        intermediateOpacity: rows.filter(row => row.intermediate).length }]
    })) }, null, 2))
})
