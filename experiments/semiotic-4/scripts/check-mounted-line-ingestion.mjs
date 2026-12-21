import assert from "node:assert/strict"
import { withInterruptedFeed } from "./interrupted-feed.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected a static-host tarball")
await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const row = (id, x, y) => ({ id, x, y })
    const host = document.createElement("div")
    document.body.appendChild(host)
    let rejected = false
    try { mountLine(host, { orderField: "rank", sort: "x" }) }
    catch (error) { rejected = /either orderField or sort/.test(error.message) }
    if (!rejected) throw Error("Conflicting path order should fail before mounting")
    for (const request of [
      { version: 2, chart: "line", rows: [] }, { version: 3, chart: "bar", rows: [] },
      { rows: [] }, { version: 3, chart: "line", rows: [], data: [] }
    ]) {
      let refused = false
      try { mountLine(host, request) } catch (error) { refused = /version 3 line|one dataset/.test(error.message) }
      if (!refused || host.childElementCount) throw Error("Invalid portable input should fail before mounting")
    }
    const ranked = mountLine(host, { sort: "x", data: [row("c", 3, 1), row("a", 1, 2)] })
    await ranked.ready
    const frame = await ranked.push(row("b", 2, 4))
    if (frame.scene.navigation.join(",") !== "a,b,c") throw Error("Late point lost x order")
    ranked()
    const anonymous = mountLine(host, { data: [{ x: 1, y: 2 }], animation: false })
    await anonymous.ready
    if (anonymous.contributorFrame) throw Error("An arrival index is not a record ID")
    anonymous()
    host.remove()
    const seed = [row("late-in-batch", 6, 6), row("first", 2, 2), row("jump", 21, 12)]
    const spec = { fitWidth: true, eventTime: { lateness: "5ms" }, aggregate: { size: "10ms", stat: "mean" } }
    window.chart = mountLine(document.querySelector("main"), { ...spec, data: seed })
    const reference = mountLine(document.querySelector("aside"), spec, { animation: false })
    await Promise.all([window.chart.ready, reference.ready, window.chart.animation.ready])
    await reference.push(seed.slice(0, 2))
    const streamed = await reference.push(seed[2])
    const direct = await window.chart.push([])
    if (window.chart.contributorFrame) throw Error("A window key cannot identify its contributors")
    reference.dispose()
    return { streamed, direct }
  })
  assert.deepEqual(result.direct, result.streamed)
  assert.equal(result.direct.scene.ingestion.held, 1)
  assert.equal(result.direct.scene.rows[0].y, 4)
  assert.match(await page.locator("[data-line-ingestion]").innerText(), /1 awaiting/)
  await page.locator("main").evaluate(el => { el.style.width = "300px" })
  await page.waitForFunction(() => window.chart.sizes.box[0] < 300)
  const fitted = await page.evaluate(async () => (await window.chart.push([])).scene)
  assert.deepEqual(fitted.ingestion, result.direct.scene.ingestion)
  assert.deepEqual(fitted.rows, result.direct.scene.rows)
  const point = fitted.segments.flat()[0]
  const where = await page.locator("main canvas").evaluate((canvas, p) => {
    const rect = canvas.getBoundingClientRect(), clip = canvas.parentElement.querySelector('svg[data-layer="marks"]').viewBox.baseVal
    return [rect.left + (p.x - clip.x) * rect.width / clip.width, rect.top + (p.y - clip.y) * rect.height / clip.height]
  }, point)
  await page.mouse.move(...where)
  assert.match(await page.getByRole("tooltip").innerText(), /\[0, 10\), 2 observations/)
  assert.match(await page.getByRole("tooltip").innerText(), /sample range 2 to 6/)
  await page.mouse.move(0, 0)
  await page.locator('main [role="group"][tabindex="0"]').focus()
  assert.match(await page.getByRole("tooltip").innerText(), /Y: 4/)
  assert.match(await page.getByRole("tooltip").innerText(), /sample range 2 to 6/)
  assert.match(await page.locator("main tbody").innerText(), /sample range 2 to 6/)
  await page.keyboard.press("Escape")
  assert.equal(await page.getByRole("tooltip").count(), 0)
  const held = await page.evaluate(async () => {
    await window.chart.flush()
    await window.chart.push({ id: "too-early", x: 7, y: 999 })
    return (await window.chart.push([])).scene
  })
  assert.deepEqual(held.rows.map(row => row.y), [4, 12])
  assert.equal(held.ingestion.lateCount, 1)
  assert.match(await page.locator("[data-line-ingestion]").innerText(), /1 late arrivals/)
  assert.equal(await page.locator("tbody tr").count(), 2)
  await page.evaluate(async () => {
    await window.chart.clear()
    await window.chart.push([{ id: "same", x: 2, y: 5 }, { id: "next", x: 30, y: 4 }])
    await window.chart.flush()
  })
  assert.ok(!(await page.locator("tbody").innerText()).includes("window:20"))
  assert.equal(await page.locator("[data-line-ingestion]").isVisible(), false)
  await page.evaluate(() => {
    window.chart.dispose()
    document.querySelector("main").style.width = ""
  })
  assert.equal(await page.locator("#keep").count(), 1)
  const retry = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const root = document.querySelector("main")
    const spec = { animation: false, eventTime: { lateness: 10 }, aggregate: { size: 10, stat: "sum", retain: 2 },
      data: [{ x: 1, y: 3 }, { x: 11, y: 2 }, { x: 21, y: 4 }] }
    const subject = mountLine(root, spec)
    const control = mountLine(document.querySelector("aside"), spec)
    try {
      await Promise.all([subject.ready, control.ready])
      const table = root.querySelector("tbody")
      const before = table.textContent
      const numberAwaiting = root.querySelector("[data-line-ingestion]").textContent
      let error
      try { await subject.push([{ x: 31, y: 1e308 }, { x: 32, y: 1e308 }, { x: 50, y: 2 }]) }
      catch (reason) { error = reason.message }
      const preservedDisplay = table === root.querySelector("tbody") && table.textContent === before
        && root.querySelector("[data-line-ingestion]").textContent === numberAwaiting
      const corrected = [{ x: 31, y: 4 }, { x: 32, y: -1 }, { x: 50, y: 2 }]
      const [recovered, expected] = await Promise.all([subject.push(corrected), control.push(corrected)])
      const [flushed, expectedFlush] = await Promise.all([subject.flush(), control.flush()])
      return { error, preservedDisplay, recovered, expected, flushed, expectedFlush }
    } finally { subject.dispose(); control.dispose() }
  })
  assert.match(retry.error, /windowSumOverflow/)
  assert.equal(retry.preservedDisplay, true)
  assert.deepEqual(retry.recovered, retry.expected)
  assert.deepEqual(retry.flushed, retry.expectedFlush)
  assert.deepEqual(retry.recovered.scene.rows.map(row => row.y), [4, 3])
  assert.deepEqual(retry.flushed.scene.rows.map(row => row.y), [3, 2])
  const heldId = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const spec = { eventTime: { lateness: 5 }, capacity: 3, animation: false,
      data: [{ id: "visible", x: 0, y: 1 }, { id: "held", x: 10, y: 2 }] }
    const chart = mountLine(document.querySelector("main"), spec)
    try {
      await chart.ready
      const jump = { id: "jump", x: 20, y: 3 }
      let error
      try { await chart.push([jump, { id: "held", x: 20, y: 4 }]) }
      catch (reason) { error = reason.message }
      if (!error) return { error }
      await chart.push([jump, { id: "unique", x: 20, y: 4 }])
      return { error, visible: (await chart.flush()).scene.navigation }
    } finally { chart.dispose() }
  })
  assert.match(heldId.error, /duplicateId/)
  assert.deepEqual(heldId.visible, ["held", "jump", "unique"])
  const migration = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const first = document.querySelector("main"), second = document.querySelector("aside")
    const rows = [{ time: new Date("2020-01-01T00:00:00Z"), value: "12" }, { x: null, time: 55, y: 3 },
      { id: "named", time: "2020-01-03", value: null }, { x: "4", y: "7", time: 999 }]
    const direct = mountLine(first, { data: rows, animation: false })
    const pushed = mountLine(second, { animation: false })
    const one = pushed.push(rows[0]), two = pushed.push(rows.slice(1))
    rows[0].value = -99
    await Promise.all([one, two])
    const initial = (await direct.push([])).scene.rows
    const stream = (await pushed.push([])).scene.rows
    const rejected = pushed.push([{ time: 12, value: 1 }, { id: "named", x: 13, y: 2 }])
    const accepted = pushed.push({ time: 14, value: 3 })
    let error
    try { await rejected } catch (reason) { error = reason.message }
    const nextId = (await accepted).scene.rows.at(-1).id
    const resetting = pushed.clear(), rest = pushed.push({ time: 1, value: 42 })
    await resetting
    const fresh = (await rest).scene.rows
    direct.dispose(); pushed.dispose()
    const custom = mountLine(first, { xField: "measured", yField: "load", data: [{ measured: "2", load: 4, x: 100, y: -100 }] })
    const corrected = (await custom.push({ measured: 3, load: "8", y: 76 })).scene.rows
    let invalid
    try { await custom.push({ measured: "2020-02-30", load: 1 }) } catch (reason) { invalid = reason.message }
    const recovery = (await custom.push({ measured: "2020-03-01", load: 1 })).scene.rows.at(-1)
    custom.dispose()
    return { initial, stream, nextId, error, fresh, corrected, invalid, recovery }
  })
  assert.deepEqual(migration.initial, migration.stream)
  assert.deepEqual(migration.stream.map(row => [row.id, row.x, row.y]), [
    ["@semiotic:line:0", Date.UTC(2020,0,1), 12], ["@semiotic:line:1", null, 3],
    ["named", Date.UTC(2020,0,3), null], ["@semiotic:line:3", 4, 7]
  ])
  assert.match(migration.error, /duplicateId/)
  assert.equal(migration.nextId, "@semiotic:line:4")
  assert.deepEqual(migration.fresh, [{ id: "@semiotic:line:0", x: 1, y: 42 }])
  assert.deepEqual(migration.corrected.map(row => [row.x,row.y]), [[2,4],[3,8]])
  assert.match(migration.invalid, /numeric x value/)
  assert.deepEqual(migration.recovery, { id: "@semiotic:line:2", x: Date.UTC(2020,2,1), y: 1 })
  const replay = await page.evaluate(async () => {
    const { createLineReplay, mountLine } = await import("@semiotic-experiment/static-host")
    const root = document.querySelector("main")
    const spec = { eventTime: { lateness: 5 }, capacity: 3, animation: false }
    const stream = "orders:1"
    const batch = (offset, rows, op = "push") => ({ stream, offset, op, rows })
    const row = (id, x, y) => ({ id, x, y })
    const seed = batch(1, [row("a", 0, 4), row("b", 10, -3), row("held", 20, 5)])
    const late = batch(2, [row("late", 3, 6), row("next", 30, 2)])
    const corrected = batch(3, [row("b", 10, 7), row("held", 20, 5), row("next", 30, 2)], "replace")
    const flush = { stream, offset: 4, op: "flush" }
    const refusal = async fn => {
      try { await fn() } catch (e) { return e.message }
      throw Error("Expected refusal")
    }
    async function run(resume) {
      const chart = mountLine(root, spec)
      try {
        const reader = await createLineReplay(chart, stream, resume)
        const state = async () => {
          const { rows, ingestion } = (await chart.push([])).scene
          const { sourceRevision, selected } = chart.state()
          return { ids: rows.map(r => r.id), ingestion, sourceRevision, selected,
            table: root.querySelector("tbody").textContent, checkpoint: reader.checkpoint() }
        }
        const incomplete = resume && await refusal(() => reader.checkpoint())
        const first = reader.apply(seed)
        const busy = await refusal(() => reader.apply(seed))
        await first
        if (!resume) chart.select("b")
        const start = await state()
        const duplicate = await reader.apply(seed)
        const gap = await refusal(() => reader.apply(corrected))
        const missingId = await refusal(() => reader.apply(batch(2, [{ x: 4, y: 5 }])))
        const malformed = await refusal(() => reader.apply({ ...late, op: "flush" }))
        const wrong = await refusal(() => reader.apply({ ...late, stream: "orders:2" }))
        const rejected = await refusal(() => reader.apply(batch(2, [row("new", 29, 3), row("held", 32, 7)])))
        const afterRefusal = await state()
        await reader.apply(late)
        const released = await state()
        await reader.apply(corrected)
        const updated = await state()
        await reader.apply(flush)
        const afterFlush = await state()
        await reader.apply(batch(5, [row("far", 40, 4), row("ahead", 50, 9)]))
        return { ...(resume && { incomplete }), busy, start, duplicate, gap, missingId, malformed, wrong, rejected, afterRefusal, released, updated, afterFlush, end: await state() }
      } finally { chart.dispose() }
    }
    const uninterrupted = await run()
    const restored = await run(JSON.parse(JSON.stringify(uninterrupted.start.checkpoint)))
    const paused = mountLine(root, { ...spec, animation: true })
    const suspension = {}
    try {
      await paused.ready
      await paused.animation.ready
      const reader = await createLineReplay(paused, stream, uninterrupted.start.checkpoint)
      paused.animation.setPaused(true)
      suspension.start = await refusal(() => createLineReplay(paused, stream))
      suspension.before = await refusal(() => reader.apply(seed))
      paused.animation.setPaused(false)
      const applying = reader.apply(seed)
      paused.animation.setPaused(true)
      suspension.during = await refusal(() => applying)
      suspension.cursor = [reader.offset, reader.recovered]
      paused.animation.setPaused(false)
      suspension.retry = await reader.apply(seed)
      suspension.checkpoint = reader.checkpoint()
      suspension.revision = paused.state().sourceRevision
    } finally { paused.dispose() }
    const chart = mountLine(root, spec)
    try {
      const mismatch = await createLineReplay(chart, stream, { ...uninterrupted.start.checkpoint, selected: "unknown" })
      const missing = await refusal(() => mismatch.apply(seed))
      const blocked = await refusal(() => mismatch.apply(late))
      const recovered = mismatch.recovered
      const fallback = await mismatch.resync({ stream: "orders:2", rows: seed.rows })
      await mismatch.apply({ ...late, stream: "orders:2", offset: 1 })
      return { uninterrupted, restored, suspension, missing, blocked, recovered, fallback, current: mismatch.checkpoint() }
    } finally { chart.dispose() }
  })
  assert.match(replay.suspension.start, /Resume presentation before starting/)
  assert.match(replay.suspension.before, /retry offset 1/)
  assert.match(replay.suspension.during, /retry offset 1/)
  assert.deepEqual(replay.suspension.cursor, [0, false])
  assert.equal(replay.suspension.retry, "accepted")
  assert.equal(replay.suspension.revision, 1)
  assert.deepEqual(replay.suspension.checkpoint, replay.uninterrupted.start.checkpoint)
  assert.match(replay.missing, /Checkpoint selection is missing/)
  assert.match(replay.blocked, /Restart replay/)
  assert.equal(replay.recovered, false)
  assert.deepEqual(replay.fallback, { stream: "orders:2", offset: 0, selected: null })
  assert.deepEqual(replay.current, { stream: "orders:2", offset: 1, selected: null })
  const { incomplete, ...restored } = replay.restored
  assert.match(incomplete, /replay to complete/)
  assert.deepEqual(restored, replay.uninterrupted)
  assert.match(restored.busy, /Await/)
  assert.equal(restored.duplicate, "duplicate")
  assert.match(restored.gap, /offset 2/)
  assert.match(restored.wrong, /another stream/)
  assert.match(restored.missingId, /stable string IDs/)
  assert.match(restored.malformed, /flush cannot carry/)
  assert.match(restored.rejected, /duplicateId/)
  assert.deepEqual(restored.afterRefusal, restored.start)
  assert.equal(restored.start.ingestion.held, 1)
  assert.equal(restored.released.ingestion.lateCount, 1)
  assert.equal(restored.released.ingestion.latestEventTime - 5, 25)
  assert.equal(restored.released.ingestion.releasedThrough, 20)
  assert.deepEqual(restored.released.ids, ["a", "b", "held"])
  assert.equal(restored.updated.selected.id, "b")
  assert.ok(restored.updated.selected.cells.includes("7"))
  assert.deepEqual(restored.afterFlush.ids, ["b", "held", "next"])
  assert.equal(restored.end.sourceRevision, 5)
  assert.equal(restored.end.selected, null)
  assert.deepEqual(restored.end.ids, ["held", "next", "far"])
  await checkReconnect(page)
  for (const renderer of ["svg", "canvas"]) await checkResync(page, renderer)
  const boundary = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const owner = mountLine(document.querySelector("main"), {
      aggregate: { size: 0.1, stat: "count" }, animation: false,
      data: [{ id: "below", x: 0.6, y: 8 }]
    })
    await owner.ready
    await owner.push({ id: "edge", x: 6 * 0.1, y: 11 })
    const page = await owner.semanticScene()
    const table = document.querySelector("main tbody").innerText
    owner.dispose()
    return { windows: page.table.rows.map(r => [r.id, r.details.window]), table }
  })
  assert.deepEqual(boundary.windows.map(([id, w]) => [id, w.start, w.end, w.count]), [
    ["window:0.5", 0.5, 6 * 0.1, 1],
    ["window:" + (6 * 0.1), 6 * 0.1, 7 * 0.1, 1]
  ])
  assert.match(boundary.table, /sample range 8 to 8/)
  assert.match(boundary.table, /sample range 11 to 11/)
  console.log(browserEngine + " verified line field and ID migration, ordered concurrent updates, event-time rollback, reconnect, replay, snapshot resync, hover, keyboard access and clear.")
}, "@semiotic-experiment/static-host")

// Reusing an ID in another source must never transfer the old selection,
// even for a synchronous subscriber seeing the first new frame.
async function checkResync(page, renderer) {
  const report = await page.evaluate(async renderer => {
    const { createLineReplay, mountLine } = await import("@semiotic-experiment/static-host")
    const root = document.querySelector("main")
    const plot = { width: 340, height: 200 }
    const row = (id, x, y) => ({ id, x, y })
    const spec = { version: 3, chart: "line", plot, eventTime: { lateness: 5 },
      annotations: [{ type: "label", id: "old", pointId: "first", label: "Old sale", placement: "fixed", noWrap: true }],
      rows: [row("first", 1, 1), row("held", 10, 2)] }
    const snapshot = { stream: "next", rows: [row("first", 20, 10), row("held", 30, 12)] }
    const next = { stream: "next", offset: 1, op: "push", rows: [row("late", 12, -5), row("tail", 50, 2)] }
    const chart = mountLine(root, spec, { renderer, animation: true })
    const refusal = async action => {
      try { await action() } catch (error) { return error.message }
      throw Error("Expected refusal")
    }
    const read = async chart => {
      const { rows, ingestion } = (await chart.push([])).scene
      return { rows, ingestion, selected: chart.state().selected }
    }
    try {
      const log = await createLineReplay(chart, "old")
      await chart.animation.ready
      await log.apply({ ...next, stream: "old", rows: [row("extra", 15, 5)] })
      chart.select("first")
      chart.focusMark("first")
      const before = log.checkpoint()
      const table = root.querySelector("table")
      const invalid = await refusal(() => log.resync({ ...snapshot, rows: [row("a".repeat(257), 1, 2)] }))
      const duplicate = await refusal(() => log.resync({ ...snapshot, rows: [...snapshot.rows, snapshot.rows[0]] }))
      const missing = await refusal(() => log.resync({ ...snapshot, rows: [{ x: 42, y: 5 }] }))
      const reused = await refusal(() => log.resync({ ...snapshot, stream: "old" }))
      const changing = log.resync(snapshot)
      chart.animation.setPaused(true)
      const paused = await refusal(() => changing)
      chart.animation.setPaused(false)
      const preserved = log.checkpoint()
      const note = () => root.querySelector('[data-annotation-id="old"]') !== null
      const keptNote = note()
      const observed = []
      const stop = chart.subscribe(state => observed.push([state.generation, state.selected?.id ?? null, state.focused?.id ?? null]))
      const start = log.resync(snapshot)
      const busy = await refusal(() => log.apply(next))
      const accepted = await start
      stop()
      const status = root.querySelector('[data-reading][role="status"]').textContent
      const visible = await read(chart)
      const staleNote = note()
      const stale = await refusal(() => log.apply({ ...next, stream: "old" }))
      const retired = await refusal(() => log.resync({ ...snapshot, stream: "old" }))
      await log.apply(next)
      chart.select("held")
      const resumed = await read(chart)
      const saved = log.checkpoint()
      const fresh = mountLine(document.querySelector("aside"), { ...spec, rows: snapshot.rows }, { renderer, animation: false })
      try {
        const replay = await createLineReplay(fresh, saved.stream, saved)
        await replay.apply(next)
        const cold = await read(fresh)
        const empty = await log.resync({ stream: "empty", rows: [] })
        return { duplicate, invalid, missing, reused, paused, before, preserved, keptNote, staleNote, accepted, busy, stale, retired, status,
          observed, visible, saved, resumed, cold, empty, cleared: await read(chart), stable: table === root.querySelector("table") }
      } finally { fresh.dispose() }
    } finally { chart.dispose() }
  }, renderer)
  assert.match(report.duplicate, /duplicateId/)
  assert.match(report.invalid, /invalidId/)
  assert.equal(report.keptNote, true)
  assert.equal(report.staleNote, false)
  assert.match(report.missing, /stable string IDs/)
  assert.match(report.reused, /new stream identity/)
  assert.match(report.paused, /Resume presentation/)
  assert.deepEqual(report.before, { stream: "old", offset: 1, selected: "first" })
  assert.deepEqual(report.preserved, report.before)
  assert.match(report.busy, /Await/)
  assert.match(report.stale, /another stream/)
  assert.match(report.retired, /new stream identity/)
  assert.deepEqual(report.accepted, { stream: "next", offset: 0, selected: null })
  assert.deepEqual(report.observed, [[1, null, null]])
  assert.match(report.status, /New stream.*selections cleared/)
  assert.equal(report.visible.ingestion.held, 1)
  assert.equal(report.visible.selected, null)
  assert.equal(report.visible.rows[0].y, 10)
  assert.deepEqual(report.saved, { stream: "next", offset: 1, selected: "held" })
  assert.equal(report.resumed.ingestion.lateCount, 1)
  assert.deepEqual(report.cold, report.resumed)
  assert.deepEqual(report.empty, { stream: "empty", offset: 0, selected: null })
  assert.deepEqual(report.cleared.rows, [])
  assert.equal(report.stable, true)
}

async function checkReconnect(page) {
  const stream = "sales"
  const rows = [{ id: "a", x: 1, y: 3 }, { id: "b", x: 2, y: 5 }]
  const first = { stream, offset: 1, op: "push", rows }
  const corrected = { stream, offset: 2, op: "replace", rows: [rows[0], { ...rows[1], y: 8 }] }
  await withInterruptedFeed(first, corrected, async (url, requested) => {
    const result = await page.evaluate(async url => {
      const { createLineReplay, mountLine } = await import("@semiotic-experiment/static-host")
      const chart = mountLine(document.querySelector("main"), { animation: false })
      try {
        const reader = await createLineReplay(chart, "sales")
        async function receive() {
          const response = await fetch(url + (reader.offset + 1))
          const statuses = []
          for (const delivery of await response.json()) statuses.push(await reader.apply(delivery))
          return statuses
        }
        await receive()
        chart.select("b")
        const before = reader.checkpoint()
        let interrupted = false
        try { await receive() } catch { interrupted = true }
        const after = reader.checkpoint()
        const statuses = await receive()
        const { selected, sourceRevision } = chart.state()
        return { before, after, interrupted, statuses, selected, sourceRevision }
      } finally { chart.dispose() }
    }, url)
    assert.deepEqual(requested, ["/from/1", "/from/2", "/from/2"])
    assert.equal(result.interrupted, true)
    assert.deepEqual(result.before, { stream, offset: 1, selected: "b" })
    assert.deepEqual(result.after, result.before)
    assert.deepEqual(result.statuses, ["duplicate", "accepted"])
    assert.equal(result.sourceRevision, 2)
    assert.equal(result.selected.id, "b")
    assert.ok(result.selected.cells.includes("8"))
  })
}
