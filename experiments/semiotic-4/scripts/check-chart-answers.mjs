import { checkLiveWindowReading } from "./live-window-reading.mjs"
import { checkContinuity } from "./check-continuity.mjs"
import { checkMovingBins } from "./moving-bin-reading.mjs"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFile, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [staticArchive, communicationArchive, scatterArchive, feedsArchive, snapshotArchive, compiler] = process.argv.slice(2)
assert.ok(staticArchive && communicationArchive && scatterArchive && feedsArchive && snapshotArchive && compiler,
  "Pass the static-host, communication, scatter-host, chart-feeds and snapshot tarballs and the scatter compiler")
const host = "@semiotic-experiment/static-host"
const communication = "@semiotic-experiment/communication"

const extras = [[communication, communicationArchive], ["@semiotic-experiment/scatter-host", scatterArchive],
  ["@semiotic-experiment/chart-feeds", feedsArchive], ["@semiotic-experiment/snapshot", snapshotArchive]]
  .map(([name, tarball]) => ({ name, specifier: name, tarball }))
extras.push({ name: host, specifier: host + "/reading-annotations", tarball: staticArchive })
await withPackedBrowser(staticArchive, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await copyFile(new URL("../packages/communication/test/typed-owners.mts", import.meta.url), join(consumer, "typed-owners.mts"))
    // Assert exact agreement of both public unions with the registry used by Rust.
    const vocab = JSON.parse(await readFile(new URL("../contracts/frame-vocabulary.json", import.meta.url)))
    const roster = items => JSON.stringify(Object.fromEntries(items.map(({ id }) => [id, true])))
    await writeFile(join(consumer, "frame-keys.mts"), `
      import type { ContinuityFrame, ReadingFact } from "@semiotic-experiment/static-host"
      type Frame = Parameters<ContinuityFrame["pinReading"]>[1][number]
      const frames: Record<Frame, true> = ${roster(vocab.frames)}
      const facts: Record<ReadingFact, true> = ${roster(vocab.facts)}
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--noEmit", "--strict", "--exactOptionalPropertyTypes", "--target", "es2022",
      "--module", "nodenext", "typed-owners.mts", "frame-keys.mts"], { cwd: consumer, stdio: "inherit" })
  }
  const report = await page.evaluate(async () => {
    const { mountChart } = await import("@semiotic-experiment/static-host")
    const { annotateChartAnswer, observeChartAnswer } = await import("@semiotic-experiment/communication")
    const chart = mountChart(document.querySelector("main"), {
      version: 3, chart: "line", plot: { width: 400, height: 180 },
      labels: { title: "Measured output", yLabel: "Units" },
      rows: [{ id: "opening", x: 1, y: 3 }, { id: "no-reading", x: 2, y: null }, { id: "afternoon", x: 3, y: 12 }],
      annotations: [{ type: "callout", pointId: "opening", label: "First shift", id: "answer-0" },
        { type: "label", pointId: "opening", label: "Withdrawn", id: "withdrawn", lifecycle: { status: "retracted" } },
        { type: "label", pointId: "absent", label: "Missing anchor", id: "absent" }]
    })
    await chart.ready
    const request = { sourceId: "shift", question: { kind: "extreme", column: 1, operation: "max" } }
    const first = await annotateChartAnswer(chart, request, { pageSize: 1 })
    const initial = Array.from(document.querySelectorAll("main [data-annotation-id]"), el => el.getAttribute("aria-label"))
    const placed = await chart.annotationScene()
    const comparison = await observeChartAnswer(chart, {
      sourceId: "shift", question: { kind: "compare", left: "opening", right: "afternoon", column: 1 }
    })
    const derived = mountChart(document.querySelector("aside"), comparison.chart)
    await derived.ready
    const derivedRows = (await derived.semanticScene()).table.rows.map(row => [row.id, row.cells, row.shape.kind])
    const empty = await derived.annotationScene()
    let rejected = false
    try { await chart.push({ id: "opening", x: 8, y: 500 }) } catch { rejected = true }
    const retainedNotes = document.querySelectorAll("main [data-annotation-id]").length
    await chart.push({ id: "closing", x: 4, y: 15 })
    const afterPush = Array.from(document.querySelectorAll("main [data-annotation-id]"), el => el.getAttribute("aria-label"))
    const kept = await chart.annotationScene()
    const stalePlacement = await chart.setAnswerAnnotations(first.answer.annotations, first.answer.source.revision)
    const next = await annotateChartAnswer(chart, request)
    window.checkPausedAnnotations = async () => {
      chart.setAnimation({ changes: true })
      await chart.animation.ready
      chart.animation.setPaused(true)
      await chart.push({ id: "night", x: 7, y: 20 })
      const paused = await chart.annotationScene()
      const reading = await observeChartAnswer(chart, request)
      chart.animation.setPaused(false)
      return [paused, await chart.annotationScene(), reading, await observeChartAnswer(chart, request)]
    }
    window.disposeAnswerCharts = () => { derived.dispose(); chart.dispose() }
    return { first, initial, placed, kept, empty, derivedRows, comparison, rejected, retainedNotes, afterPush, stalePlacement, next }
  })
  assert.equal(report.first.applied, true)
  assert.equal(report.first.answer.citations[0].id, "afternoon")
  assert.equal(report.first.answer.evidence.omittedRowCount, 1)
  assert.equal(report.initial.length, 2)
  assert.match(report.initial.join(" "), /Maximum Units.*12.*afternoon/)
  assert.equal(report.placed.scope, "placed-overlay")
  assert.equal(report.placed.status, "available")
  assert.equal(report.placed.presentedRevision, report.first.answer.source.revision)
  assert.deepEqual(report.placed.annotations.map(note => [note.id, note.origin, note.pointId, note.text]), [
    ["answer-0", "authored", "opening", report.initial[0]], ["answer-1", "answer", "afternoon", report.initial[1]]])
  assert.ok(report.placed.annotations.every(note => note.kind === "callout" && note.placement.width > 0 && note.placement.height > 0))
  assert.ok(report.empty.status === "available" && report.empty.annotations.length === 0)
  assert.deepEqual(report.kept.annotations.map(item => item.origin), ["authored"])
  assert.deepEqual(report.derivedRows, [["row-0", ["opening", 3], "rect"], ["row-2", ["afternoon", 12], "rect"]])
  assert.equal(report.comparison.comparison.difference, -9)
  assert.equal(report.rejected, true)
  assert.equal(report.retainedNotes, 2)
  assert.deepEqual(report.afterPush, ["First shift"])
  assert.equal(report.stalePlacement, false)
  assert.equal(report.next.applied, true)
  assert.equal(report.next.answer.annotations[0].pointId, "closing")
  await hoverCanvasReading(page.locator("main"), /afternoon/)
  const tooltip = page.locator("main").getByRole("tooltip")
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /afternoon.*12/)
  await page.keyboard.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  await page.locator("main").getByRole("img", { name: /Maximum Units.*15.*closing/ }).waitFor()
  assert.equal(await page.locator("aside tbody tr").count(), 2)
  await hoverCanvasReading(page.locator("aside"), /opening/)
  await hoverCanvasReading(page.locator("aside"), /afternoon/)
  const [paused, resumed, pausedReading, resumedReading] = await page.evaluate(() => window.checkPausedAnnotations())
  assert.ok(paused.paused && paused.sourceRevision > paused.presentedRevision)
  assert.equal(pausedReading.extreme.value, 20)
  assert.equal(pausedReading.source.revision, paused.sourceRevision)
  assert.equal(pausedReading.evidence.presentation.presentedRevision, paused.presentedRevision)
  assert.equal(resumedReading.evidence.presentation.presentedRevision, resumedReading.source.revision)
  assert.deepEqual(paused.annotations.map(note => note.origin), ["authored"])
  assert.ok(!resumed.paused && resumed.presentedRevision === resumed.sourceRevision)
  await page.evaluate(() => window.disposeAnswerCharts())
  const crossings = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const { observeChartAnswer } = await import("@semiotic-experiment/communication")
    const chart = mountLine(document.querySelector("main"), { aggregate: { size: 10, stat: "mean" },
      data: [{ x: 1, y: 0 }, { x: 2, y: 10 }, { x: 11, y: 5 }, { x: 12, y: 5 }] })
    try {
      await chart.ready
      const request = id => ({ sourceId: "sensors", question: { kind: "window-threshold", id, threshold: 8, quantifier: "any" } })
      const answers = []
      for (const id of ["window:0", "window:10"]) {
        const answer = await observeChartAnswer(chart, request(id), { pageSize: 1 })
        answers.push([answer.citations[0].cells[1], answer.threshold.exceeded, answer.threshold.window.sampleRange])
      }
      return answers
    } finally { chart.dispose() }
  })
  assert.deepEqual(crossings, [[5, true, { minimum: 0, maximum: 10 }], [5, false, { minimum: 5, maximum: 5 }]])
  await checkLiveWindowReading(page)
  await checkMovingBins(page)
  await checkContinuity(page)
  const snapshotRequest = JSON.parse(await readFile(new URL("../examples/snapshot-compile.json", import.meta.url), "utf8"))
  const bundle = execFileSync(resolve(compiler), ["compile"], {
    input: JSON.stringify({ ...snapshotRequest, spatialNavigation: true }), encoding: "utf8"
  })
  const epochs = await page.evaluate(async bundle => {
    const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
    const { mountSnapshot } = await import("@semiotic-experiment/snapshot")
    const { annotateChartAnswer, observeChartAnswer, verifyChartAnswer } = await import("@semiotic-experiment/communication")
    const element = document.querySelector("main")
    const live = await mountScatterplot(element, { data: [{ id: "native", x: 1, y: 2 }], animation: false })
    try {
      const { answer, applied } = await annotateChartAnswer(live, { sourceId: "scatter", question: { kind: "lookup", id: "native" } })
      if (applied || answer.annotations.length !== 1) throw Error("Scatter without an annotation provider should return its answer and callout")
      if (live.annotationScene().status !== "unavailable") throw Error("A missing scatter provider must report unavailable")
    } finally { live.dispose() }
    const snapshot = await mountSnapshot(element, bundle)
    const request = { sourceId: "snapshot", question: { kind: "extreme", column: 1, operation: "max" } }
    try {
      const first = await observeChartAnswer(snapshot, request, { pageSize: 2 })
      const current = () => ({ id: request.sourceId, generation: snapshot.state().generation })
      const valid = verifyChartAnswer(first, snapshot.semanticScene(), current())
      await snapshot.replace(bundle)
      const obsolete = verifyChartAnswer(first, snapshot.semanticScene(), current())
      const next = await observeChartAnswer(snapshot, request)
      return { valid, obsolete, old: first.source, next: next.source, cited: next.citations[0].id }
    } finally { snapshot.dispose() }
  }, bundle)
  assert.ok(epochs.valid && !epochs.obsolete)
  assert.equal(epochs.old.revision, epochs.next.revision)
  assert.ok(epochs.next.generation > epochs.old.generation)
  assert.equal(epochs.cited, 4)
  console.log(browserEngine + " rendered the signed comparison, annotated the current source, retained notes on rejection, and removed stale callouts on commit.")
}, host, extras)
