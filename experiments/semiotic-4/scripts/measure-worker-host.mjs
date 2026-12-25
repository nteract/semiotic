// What a worker costs and saves on a scatterplot, next to the same chart on
// the main thread. Answers are checked. Times and bytes are only reported.
// Usage: node scripts/measure-worker-host.mjs <scatter-host.tgz> [report.json]
import assert from "node:assert/strict"
import { writeFile } from "node:fs/promises"
import { cpus, platform, release } from "node:os"
import { serialize } from "node:v8"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, output] = process.argv.slice(2)
assert.ok(tarball, "Expected the packed scatter host")
const sizes = [100, 1000, 10000]
const rates = [{ every: 100, batch: 1 }, { every: 16, batch: 1 }, { every: 16, batch: 5 }, { every: 16, batch: 5, together: true }]
const streamFor = 1000, rounds = 2

/** Everything the page needs. Runs before the first mount, so each Worker is watched from its first message. */
async function install(page) {
  await page.addInitScript(() => {
    const Native = window.Worker
    const watch = window.watch = { held: null, frames: [], busy: 0, longest: 0, asked: 0 }
    window.Worker = class extends Native {
      set onmessage(handler) {
        super.onmessage = handler && (event => {
          const deliver = () => {
            const start = performance.now()
            const { data } = event // The browser copies the message out here.
            const read = performance.now()
            handler.call(this, event)
            const end = performance.now()
            watch.busy += end - start
            watch.longest = Math.max(watch.longest, end - start)
            if (data.type === "frame") watch.frames.push({ data, wait: start - watch.asked, read: read - start, paint: end - read })
            watch.after?.()
          }
          // The type is unknown until the message is read, so a hold keeps every message.
          if (watch.held) watch.held.push(deliver)
          else deliver()
        })
      }
      get onmessage() { return super.onmessage }
      postMessage(message, ...rest) {
        if (message.type === "frame") watch.asked = performance.now()
        return super.postMessage(message, ...rest)
      }
    }
  })
  await page.reload()
  await page.evaluate(async () => {
    const { loadScatterRuntime, mountScatter, mountWorkerScatter } = await import("@semiotic-experiment/scatter-host")
    const runtime = await loadScatterRuntime()
    let seed = 7
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
    // Two corners and the middle come round again in every 50 rows. A full
    // window then keeps its axes still, and always has a point in the middle.
    const fixed = [0, 100, 50]
    window.rows = (n, from = 0) => Array.from({ length: n }, (_, i) => {
      const at = fixed[(from + i) % 50]
      return { id: from + i, x: at ?? 5 + 90 * random(), y: at ?? 5 + 90 * random() }
    })
    window.open = async (kind, n, { capacity = 2 * n, data = rows(n), animated = false } = {}) => {
      const request = { version: 3, capacity, plot: { width: 640, height: 400 }, idType: "u32",
        commands: [{ op: "appendBatch", expectedRevision: 0, rows: data }] }
      // An animated chart reads the marks as they are drawn, whichever thread owns them.
      const options = { renderer: "canvas", ...(animated && { animation: { transition: false } }) }
      const root = document.getElementById(kind === "worker" ? "second" : "first")
      const chart = kind === "worker" ? mountWorkerScatter(root, request, options) : mountScatter(root, runtime, request, options)
      await chart.ready
      await chart.animation?.ready
      return { chart, root, data, next: 1000000 }
    }
    const surface = view => view.root.querySelector("[data-scatter-plot] canvas")
    /** The source ID a pointer at these plot pixels reads, or null. */
    window.touch = (view, [x, y]) => {
      const element = surface(view), box = element.getBoundingClientRect(), { plotRect } = view.scene.presentation
      element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: box.x + plotRect.x + x, clientY: box.y + plotRect.y + y }))
    }
    window.read = (view, at) => { touch(view, at); return view.chart.state().hovered?.id ?? null }
    window.median = list => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)]
    window.settle = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)))
  })
}

/** Both hosts have to name the same point, or neither may name one. */
async function answers(page, n, animated) {
  return page.evaluate(async ({ n, animated }) => {
    const direct = await open("direct", n, { animated }), worker = await open("worker", n, { data: direct.data, animated })
    const views = [direct, worker], result = { compared: 0, named: 0 }
    const look = () => { for (const view of views) view.scene = view.chart.snapshot() }
    look()
    const points = () => {
      const { marks, plot } = direct.scene, list = []
      for (let i = 0; i < 150; i++) {
        const [, x, y] = marks[Math.floor(i * marks.length / 150)]
        list.push([x + (i % 5) - 2, y + (i % 3) - 1], [(i * 97.3) % plot.width, (i * 61.7) % plot.height])
      }
      return list
    }
    function compare(stage) {
      for (const at of points()) {
        const [a, b] = views.map(view => read(view, at))
        if (a !== b) throw Error(stage + " at " + at + ": direct " + a + ", worker " + b)
        result.compared++
        if (a !== null) result.named++
      }
    }
    compare("settled")
    const both = async command => {
      for (const { chart } of views) {
        const receipt = await chart.dispatch({ ...command, expectedRevision: chart.committedRevision })
        if (!("revision" in receipt)) throw Error(JSON.stringify(receipt))
        await chart.presented?.(receipt.revision)
      }
      look()
    }
    await both({ op: "select", id: direct.data[5].id })
    compare("selected")

    // Hold the worker's messages while each change is on its way, first the
    // receipt and then the frame. The old picture is still on the screen, so
    // it goes on answering, as the direct chart does before the same change.
    for (const [stage, command] of [["resize", { op: "resizeViewport", plot: { width: 480, height: 300 } }],
      ["lag", { op: "append", row: { id: 777777, x: 50, y: 50 } }]]) {
      compare("before " + stage)
      const { chart } = worker
      watch.held = []
      const receipt = chart.dispatch({ ...command, expectedRevision: chart.committedRevision })
      while (watch.held.length < 1) await settle()
      compare(stage + " before its receipt")
      watch.held.shift()()
      const { revision } = await receipt
      if (chart.committedRevision !== revision || chart.presentedRevision === revision) throw Error("Expected a commit without its frame")
      compare(stage + " before its frame")
      while (watch.held.length < 1) await settle()
      const late = watch.held
      watch.held = null
      for (const deliver of late) deliver()
      await chart.presented(revision)
      direct.chart.dispatch({ ...command, expectedRevision: direct.chart.committedRevision })
      look()
      compare("after " + stage)
    }

    // Paused, both keep the old picture and go on reading it.
    if (animated) for (const { chart } of views) {
      chart.animation.setPaused(true)
      const receipt = await chart.dispatch({ op: "append", expectedRevision: chart.committedRevision, row: { id: 888888, x: 52, y: 48 } })
      if (chart.presentedRevision === receipt.revision) throw Error("A paused chart painted")
    }
    if (animated) compare("paused")
    for (const { chart } of views) chart.animation?.setPaused(false)
    await worker.chart.presented(worker.chart.committedRevision)
    look()
    compare("resumed")
    for (const { chart } of views) chart.dispose()
    return result
  }, { n, animated })
}

/** One pointer move, and a trip to the worker and back that asks nothing of it. */
async function pointer(page, n) {
  return page.evaluate(async n => {
    const views = { direct: await open("direct", n) }
    views.worker = await open("worker", n, { data: views.direct.data })
    const result = {}
    for (const [kind, view] of Object.entries(views)) {
      view.scene = view.chart.snapshot()
      const { marks, plot } = view.scene
      // An empty spot makes a scan read every mark.
      let empty
      for (let i = 1; !empty; i++) {
        const at = [(i * 13.7) % plot.width, (i * 7.9) % plot.height]
        if (marks.every(([, x, y]) => Math.hypot(x - at[0], y - at[1]) > view.scene.presentation.legend.radius + 0.5)) empty = at
      }
      if (read(view, empty) !== null) throw Error("Expected an empty spot")
      const batch = []
      for (let i = 0; i < 15; i++) {
        const start = performance.now()
        for (let j = 0; j < 40; j++) touch(view, empty)
        batch.push((performance.now() - start) / 40)
      }
      result[kind] = { miss: median(batch) }
      // The first move after a change also builds the main thread's index.
      // The clock is coarse, so add these up instead of timing each one.
      let first = 0
      for (let i = 0; i < 20; i++) {
        const receipt = await view.chart.dispatch({ op: "select", id: view.data[i + 3].id, expectedRevision: view.chart.committedRevision })
        await view.chart.presented?.(receipt.revision)
        view.root.getBoundingClientRect() // Lay the new picture out before the clock starts.
        const start = performance.now()
        touch(view, empty)
        first += performance.now() - start
      }
      result[kind].first = first / 20
    }
    const start = performance.now()
    for (let i = 0; i < 200; i++) {
      const receipt = await views.worker.chart.dispatch({ op: "clear", expectedRevision: 0 })
      if (receipt.error !== "staleRevision") throw Error("Expected a refusal")
    }
    result.trip = (performance.now() - start) / 200
    for (const { chart } of Object.values(views)) chart.dispose()
    return result
  }, n)
}

/** Each kind of change on its own: how it travels, and how long each thread is held. */
async function changes(page, n) {
  const found = await page.evaluate(async n => {
    const result = {}
    const kinds = {
      append: view => ({ op: "append", row: rows(1, view.next++)[0] }),
      evict: view => ({ op: "append", row: rows(1, view.next++)[0] }),
      axis: view => ({ op: "append", row: { id: view.next, x: 100 + view.next++ % 1000, y: 50 } }),
      select: view => ({ op: "select", id: view.data[2 + view.next++ % 20].id }),
      resize: view => ({ op: "resizeViewport", plot: { width: 500 + view.next++ % 50, height: 400 } }),
      replace: view => ({ op: "replace", rows: rows(n, view.next += n) })
    }
    const count = n > 1000 ? 7 : 15
    for (const [name, command] of Object.entries(kinds)) {
      const row = result[name] = {}
      for (const kind of ["direct", "worker"]) {
        const view = await open(kind, n, name === "evict" ? { capacity: n } : {})
        const total = [], held = []
        watch.frames = []
        for (let i = 0; i < count + 2; i++) {
          const input = { ...command(view), expectedRevision: view.chart.committedRevision }
          await settle()
          watch.busy = 0
          const start = performance.now()
          const sent = view.chart.dispatch(input)
          const posted = performance.now() - start
          const receipt = await sent
          if (!("revision" in receipt)) throw Error(name + " " + JSON.stringify(receipt))
          await view.chart.presented?.(receipt.revision)
          if (view.chart.presentationError) throw view.chart.presentationError
          if (i < 2) continue
          total.push(performance.now() - start)
          held.push(posted + watch.busy)
        }
        row[kind] = { shown: median(total), main: median(held) }
        if (kind === "worker") {
          const frames = watch.frames.slice(2)
          row.delta = frames.filter(({ data }) => "delta" in data).length
          row.frames = frames.length
          row.read = median(frames.map(frame => frame.read))
          row.sample = JSON.stringify(frames.at(-1).data, (key, value) => typeof value === "bigint" ? Number(value) : value)
        }
        view.chart.dispose()
      }
    }
    return result
  }, n)
  for (const row of Object.values(found)) {
    // Chromium copies messages with V8's serializer, so Node can weigh one.
    row.bytes = serialize(JSON.parse(row.sample)).length
    delete row.sample
  }
  return found
}

/** New rows at a steady pace into a full window. */
async function stream(page, n, rate, kind) {
  const found = await page.evaluate(async ({ n, rate, kind, streamFor }) => {
    const view = await open(kind, n, { capacity: n }), { chart } = view
    await settle()
    watch.frames = []
    watch.busy = watch.longest = 0
    let behind = 0, since, pushes = 0, asked = 0, answered = 0
    view.scene = chart.snapshot()
    const middle = [view.scene.plot.width / 2, view.scene.plot.height / 2]
    // A reader moving over the point in the middle, which is always there.
    const reader = setInterval(() => {
      asked++
      if (read(view, middle) !== null) answered++
      touch(view, [-90, -90])
    }, 7)
    watch.after = () => {
      const now = performance.now(), late = chart.committedRevision !== chart.presentedRevision
      if (late) since ??= now
      else if (since !== undefined) { behind += now - since; since = undefined }
    }
    const pending = [], start = performance.now(), first = chart.presentedRevision
    let due = start
    while (performance.now() - start < streamFor) {
      due += rate.every
      await new Promise(done => setTimeout(done, Math.max(0, due - performance.now())))
      // A timer that fell behind does not send its missed pushes in a burst.
      due = Math.max(due, performance.now() - rate.every)
      for (let i = 0; i < (rate.together ? 1 : rate.batch); i++) {
        const input = rows(rate.together ? rate.batch : 1, view.next), before = performance.now()
        view.next += input.length
        pending.push(chart.push(input))
        const spent = performance.now() - before
        watch.busy += spent
        watch.longest = Math.max(watch.longest, spent)
        pushes += input.length
      }
    }
    const elapsed = performance.now() - start, { busy, longest } = watch
    clearInterval(reader)
    if (since !== undefined) behind += performance.now() - since
    const receipts = await Promise.all(pending)
    const refused = receipts.filter(receipt => "error" in receipt).length
    if (kind === "worker") await chart.presented(chart.committedRevision)
    watch.after = undefined
    const frames = watch.frames, full = frames.filter(({ data }) => "frame" in data)
    const pick = list => list.length ? JSON.stringify(list.at(-1).data, (key, value) => typeof value === "bigint" ? Number(value) : value) : null
    const result = { pushes, refused, elapsed, busy: busy / elapsed, longest, behind: behind / elapsed, answered: answered / asked, frames: frames.length, full: full.length,
      painted: kind === "worker" ? frames.length : chart.presentedRevision - first,
      samples: [pick(full), pick(frames.filter(({ data }) => "delta" in data))] }
    chart.dispose()
    return result
  }, { n, rate, kind, streamFor })
  const [full, delta] = found.samples.map(text => text ? serialize(JSON.parse(text)).length : 0)
  delete found.samples
  return { ...found, bytes: found.full * full + (found.frames - found.full) * delta }
}

const ms = value => value.toFixed(value < 1 ? 3 : 1), kib = value => (value / 1024).toFixed(1), percent = value => Math.round(100 * value) + "%"
await withPackedBrowser(tarball, async ({ page, browser, browserEngine }) => {
  const started = performance.now()
  await install(page)
  const report = { host: { cpu: cpus()[0].model, platform: platform() + " " + release(), browser: browserEngine + " " + browser.version() }, sizes: {} }
  for (const n of sizes) report.sizes[n] = { answers: await answers(page, n, false), animated: await answers(page, n, true), pointer: await pointer(page, n), changes: await changes(page, n) }
  report.streams = []
  for (const n of sizes.slice(1)) for (const rate of rates) {
    const runs = { direct: [], worker: [] }
    // Each host goes first once, so a warm page does not favor one of them.
    for (let round = 0; round < rounds; round++) for (const kind of round % 2 ? ["worker", "direct"] : ["direct", "worker"])
      runs[kind].push(await stream(page, n, rate, kind))
    report.streams.push({ rows: n, ...rate, ...runs })
  }

  const total = key => Object.values(report.sizes).reduce((sum, { answers, animated }) => sum + answers[key] + animated[key], 0)
  const compared = total("compared")
  console.log(`Direct and worker charts named the same point at ${compared} pointer positions, settled, selected, resized, behind, paused and resumed.`)
  console.log("\nOne pointer move, in ms")
  console.table(Object.fromEntries(sizes.map(n => {
    const { direct, worker, trip } = report.sizes[n].pointer
    return [n, { "direct": ms(direct.miss), "direct, first": ms(direct.first), "worker": ms(worker.miss), "worker, first": ms(worker.first), "round trip": ms(trip) }]
  })))
  for (const n of sizes) {
    console.log(`One change to ${n} rows. Times in ms`)
    console.table(Object.fromEntries(Object.entries(report.sizes[n].changes).map(([name, row]) => [name, { sent: row.delta === row.frames ? "delta" : row.delta ? "mixed" : "full",
      KiB: kib(row.bytes), "copy out": ms(row.read), "direct, main thread": ms(row.direct.main), "worker, main thread": ms(row.worker.main), "worker, until shown": ms(row.worker.shown) }])))
  }
  console.log("Streaming into a full window. Two runs each")
  console.table(report.streams.flatMap(({ rows, every, batch, together, ...runs }) => ["direct", "worker"].map(kind => {
    const both = key => runs[kind].map(run => run[key])
    return { rows, "asked/s": Math.round(1000 / every * batch) + (together ? " in batches" : ""), host: kind, "sent/s": both("pushes").map((v, i) => Math.round(v / runs[kind][i].elapsed * 1000)).join(" "), refused: both("refused").join(" "),
      "full/all frames": runs[kind].map(run => kind === "worker" ? run.full + "/" + run.frames : "").join(" "), "main thread busy": both("busy").map(percent).join(" "),
      "longest ms": both("longest").map(ms).join(" "), "behind": both("behind").map(percent).join(" "), "pointer answered": both("answered").map(percent).join(" "), "KiB/s": kind === "worker" ? runs[kind].map(run => Math.round(run.bytes / 1024 / run.elapsed * 1000)).join(" ") : "" }
  })))
  if (output) await writeFile(output, JSON.stringify(report, null, 1) + "\n")
  console.log("Took " + Math.round((performance.now() - started) / 1000) + " s on " + Object.values(report.host).join(", "))
})
