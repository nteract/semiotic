// A chart that is loading, has nothing to show or could not be drawn leaves an
// empty container. The placeholder has to hold the chart's room, say which of
// the three it is in ink and to assistive technology, and make way for the chart.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { chartPlaceholder } from "../packages/layout-feed/placeholder.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"

// Without a page there is nowhere to stand, and a misspelled option is refused before anything is added.
assert.throws(() => chartPlaceholder(null, { title: "Orders by day" }), error => error instanceof TypeError && error.message === "Expected a container element")
assert.throws(() => chartPlaceholder({}, { title: "Orders by day", color: "red" }), error => error instanceof TypeError && error.message === "Unknown placeholder option color")

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { chartPlaceholder, mountPlot } from "${pkg}"
      import type { ChartPlaceholder, PlaceholderOptions } from "${pkg}"
      declare const host: HTMLElement
      const options: PlaceholderOptions = { title: "Orders by day", size: { width: 600, height: 320 }, words: { empty: "No orders yet" } }
      const placeholder: ChartPlaceholder = chartPlaceholder(host, options)
      const chart = await placeholder.until(() => mountPlot(host, { data: [{ id: "a", x: 1, y: 2 }], title: "Orders by day" }))
      chart.dispose()
      const rows: number[] | null = await placeholder.until(Promise.resolve(null))
      void rows
      const state: "loading" | "empty" | "error" | "hidden" = placeholder.state
      void state
      placeholder.loading("Fetching orders")
      placeholder.empty()
      placeholder.failed(new Error("The orders service did not answer"))
      placeholder.failed("The orders service did not answer")
      placeholder.hide()
      placeholder.dispose()
      // @ts-expect-error A placeholder says which chart it stands for.
      chartPlaceholder(host, {})
      // @ts-expect-error A failure is something that happened, not a way to start.
      chartPlaceholder(host, { title: "Orders by day", state: "error" })
      // @ts-expect-error Its color comes from the page.
      chartPlaceholder(host, { title: "Orders by day", color: "red" })
      // @ts-expect-error Words are given for the states there are.
      chartPlaceholder(host, { title: "Orders by day", words: { waiting: "Please wait" } })
      // @ts-expect-error The state is read, not assigned.
      placeholder.state = "empty"
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }

  // The page reads a placeholder the way a reader and a screen reader meet it.
  await page.evaluate(async pkg => {
    const { chartPlaceholder, mountPlot } = await import(pkg)
    const main = document.querySelector("main")
    Object.assign(window, { chartPlaceholder, mountPlot })
    window.stand = (options, style = "") => {
      const host = document.createElement("div")
      host.style.cssText = style
      main.append(host)
      return { host, placeholder: chartPlaceholder(host, options) }
    }
    window.read = host => {
      const box = host.querySelector("[data-chart-placeholder]"), part = name => box.querySelector("[data-placeholder-part=" + name + "]")
      const size = node => { const rect = node.getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)] }
      const said = region => Array.from(region.children, line => [line.dataset.placeholderLine, line.textContent])
      const bars = part("bars")
      return { state: box.dataset.chartPlaceholder, box: size(box), host: size(host), border: getComputedStyle(box).borderTopStyle,
        bars: getComputedStyle(bars).display !== "none", moving: bars.getAnimations().length, status: said(part("status")), alert: said(part("alert")),
        roles: [part("status").getAttribute("role"), part("alert").getAttribute("role"), bars.getAttribute("aria-hidden")], words: size(part("status")) }
    }
    window.tick = () => new Promise(done => setTimeout(done, 0))
  }, pkg)

  // Loading holds the stated room, narrows with its container and keeps its shape.
  const states = await page.evaluate(async () => {
    const { host, placeholder } = window.stand({ title: "Orders by day", size: { width: 600, height: 320 } })
    const seen = { loading: window.read(host), state: placeholder.state }
    host.style.width = "300px"
    seen.narrow = window.read(host).box
    host.style.width = ""
    placeholder.loading("Fetching orders")
    seen.fetching = window.read(host).status
    placeholder.empty()
    seen.empty = window.read(host)
    placeholder.empty("No orders in these days")
    seen.none = window.read(host).status
    // What failed is said where it interrupts. What is pending or absent is not.
    placeholder.failed(new Error("Reading outside the extent"))
    seen.failed = window.read(host)
    placeholder.failed("The orders service did not answer")
    seen.told = window.read(host).alert
    placeholder.failed(undefined)
    seen.unexplained = window.read(host).alert
    placeholder.failed(new Error("  " + "x".repeat(300)))
    const [, , [, reason]] = window.read(host).alert
    seen.cut = [reason.length, reason.endsWith("x…"), reason.startsWith("x")]
    // A reason is text. Markup in an error stays what was typed.
    placeholder.failed(new Error("<img src=x onerror=alert(1)><b>bold</b>"))
    seen.markup = [window.read(host).alert[2][1], host.querySelectorAll("img, b").length]
    // Out of sight it takes no room and says nothing.
    placeholder.hide()
    seen.hidden = window.read(host)
    placeholder.loading()
    seen.again = [placeholder.state, window.read(host).box]
    try { placeholder.loading("") } catch (error) { seen.wordless = error.message }
    placeholder.dispose()
    placeholder.dispose()
    seen.gone = host.children.length
    // A fetch or a framework event can arrive after the placeholder is put away. It is ignored, and work still runs.
    placeholder.loading()
    placeholder.failed(new Error("Too late"))
    seen.disposed = [placeholder.state, host.children.length, document.querySelectorAll("[data-chart-placeholder]").length]
    seen.spent = await placeholder.until(async () => "ran")
    host.remove()
    return seen
  })
  const named = words => [["name", "Orders by day"], ["words", words]]
  assert.deepEqual(states.loading, { state: "loading", box: [600, 320], host: [1024 - 16, 320], border: "solid", bars: true, moving: 1,
    status: named("Loading"), alert: [], roles: ["status", "alert", "true"], words: states.loading.words })
  assert.ok(states.loading.words[1] > 30, "The words are in view")
  assert.deepEqual([states.state, states.narrow, states.fetching], ["loading", [300, 160], named("Fetching orders")])
  assert.deepEqual({ ...states.empty, words: 0 }, { state: "empty", box: [600, 320], host: [1008, 320], border: "dashed", bars: false, moving: 0,
    status: named("No data"), alert: [], roles: ["status", "alert", "true"], words: 0 })
  assert.deepEqual(states.none, named("No orders in these days"))
  assert.deepEqual({ ...states.failed, words: 0 }, { state: "error", box: [600, 320], host: [1008, 320], border: "dashed", bars: false, moving: 0,
    status: [], alert: [...named("Could not be shown"), ["reason", "Reading outside the extent"]], roles: ["status", "alert", "true"], words: 0 })
  assert.deepEqual(states.told, [...named("Could not be shown"), ["reason", "The orders service did not answer"]])
  assert.deepEqual(states.unexplained, named("Could not be shown"))
  assert.deepEqual([states.cut, states.markup], [[240, true, true], ["<img src=x onerror=alert(1)><b>bold</b>", 0]])
  assert.deepEqual({ ...states.hidden, words: 0 }, { state: "hidden", box: [1, 1], host: [1008, 0], border: "none", bars: false, moving: 0,
    status: [], alert: [], roles: ["status", "alert", "true"], words: 0 })
  assert.deepEqual([states.again, states.wordless, states.gone, states.disposed, states.spent],
    [["loading", [600, 320]], "Expected words as text", 0, ["hidden", 0, 0], "ran"])

  // Other words, other first states, and rooms too small to write in.
  const options = await page.evaluate(() => {
    const seen = {}
    const french = window.stand({ title: "Commandes par jour", words: { loading: "Chargement", empty: "Aucune donnée", failed: "Affichage impossible" } })
    seen.usual = window.read(french.host).box
    seen.french = [window.read(french.host).status[1][1]]
    french.placeholder.empty()
    seen.french.push(window.read(french.host).status[1][1])
    french.placeholder.failed(new Error("Hors de la plage"))
    seen.french.push(window.read(french.host).alert[1][1])
    const empty = window.stand({ title: "Orders by day", state: "empty", size: { width: 400, height: 200 } })
    seen.startsEmpty = [empty.placeholder.state, window.read(empty.host).status[1][1]]
    const hidden = window.stand({ title: "Orders by day", state: "hidden" })
    seen.startsHidden = [hidden.placeholder.state, window.read(hidden.host).host[1]]
    // A sparkline's room has no space for words, so they are kept for assistive technology.
    const tiny = window.stand({ title: "Orders by day", size: { width: 100, height: 24 } })
    const small = window.read(tiny.host)
    seen.tiny = [small.box, small.words, small.bars, small.status, getComputedStyle(tiny.host.firstChild).paddingTop]
    tiny.placeholder.failed("No answer")
    seen.tinyFailed = [window.read(tiny.host).box, window.read(tiny.host).alert.length]
    // A short room has words and no bars.
    const short = window.stand({ title: "Orders by day", size: { width: 300, height: 80 } })
    seen.short = [window.read(short.host).box, window.read(short.host).bars, window.read(short.host).words[1] > 30]
    // It is drawn in the page's ink.
    const dark = window.stand({ title: "Orders by day", size: { width: 300, height: 160 } }, "background:#101418;color:rgb(220, 226, 232);font-family:Georgia,serif")
    const box = dark.host.firstChild, line = box.querySelector("[data-placeholder-line=name]")
    seen.ink = [getComputedStyle(line).color, getComputedStyle(line).fontFamily, getComputedStyle(box).borderTopColor.replace(/\s/g, ""),
      getComputedStyle(box.querySelector("[data-placeholder-part=bars]").firstChild).backgroundColor]
    const refusals = []
    for (const [container, bad] of [
      [dark.host, {}], [dark.host, { title: " " }], [dark.host, { title: "Orders", size: { width: 0, height: 100 } }], [dark.host, { title: "Orders", size: { width: 300 } }],
      [dark.host, { title: "Orders", size: { width: 300, height: 20000 } }], [dark.host, { title: "Orders", state: "error" }],
      [dark.host, { title: "Orders", words: { waiting: "Please wait" } }], [dark.host, { title: "Orders", words: { empty: "" } }],
      [dark.host, { title: "Orders", color: "red" }], ["#first", { title: "Orders" }]
    ]) try { window.chartPlaceholder(container, bad); refusals.push("accepted") } catch (error) { refusals.push(error.name + ": " + error.message) }
    seen.refusals = refusals
    seen.left = dark.host.children.length
    for (const { host, placeholder } of [french, empty, hidden, tiny, short, dark]) { placeholder.dispose(); host.remove() }
    return seen
  })
  assert.deepEqual(options, {
    usual: [600, 400], french: ["Chargement", "Aucune donnée", "Affichage impossible"], startsEmpty: ["empty", "No data"], startsHidden: ["hidden", 0],
    tiny: [[100, 24], [1, 1], false, [["name", "Orders by day"], ["words", "Loading"]], "0px"], tinyFailed: [[100, 24], 3], short: [[300, 80], false, true],
    ink: ["rgb(220, 226, 232)", "Georgia, serif", "color(srgb0.8627450.8862750.909804/0.3)", "rgb(220, 226, 232)"],
    refusals: ["TypeError: Expected title as text", "TypeError: Expected title as text", "RangeError: Expected a size with a width and height above zero",
      "RangeError: Expected a size with a width and height above zero", "RangeError: Expected a size with a width and height above zero",
      "TypeError: Expected state as loading, empty or hidden", "TypeError: Unknown placeholder words.waiting", "TypeError: Expected words.empty as text",
      "TypeError: Unknown placeholder option color", "TypeError: Expected a container element"],
    // A refusal adds nothing to the container.
    left: 1
  })

  // The placeholder stands until the chart does, then the chart has the container.
  const mounted = await page.evaluate(async () => {
    const { host, placeholder } = window.stand({ title: "Orders by day", size: { width: 600, height: 400 } })
    const data = [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 5 }, { id: "c", x: 3, y: 4 }]
    const work = placeholder.until(() => window.mountPlot(host, { data, title: "Orders by day" }))
    const seen = { during: [placeholder.state, window.read(host).box] }
    const chart = await work
    seen.after = [placeholder.state, window.read(host).box, window.read(host).status, host.children.length, host.firstElementChild.dataset.chartPlaceholder,
      host.querySelectorAll("canvas, svg").length > 0, typeof chart.reset]
    // New readings can fail to arrive long after the chart is up. The statement is heard from a region that was already there.
    placeholder.failed("The orders service did not answer")
    seen.later = [placeholder.state, window.read(host).alert.length, window.read(host).box, host.querySelectorAll("canvas, svg").length > 0]
    chart.dispose()
    // A mount that is refused leaves its reason and still rejects for whoever is waiting.
    let refused
    try { await placeholder.until(window.mountPlot(host, { data: [...data, data[0]], title: "Orders by day" })) } catch (error) { refused = error }
    seen.refused = [placeholder.state, refused instanceof Error, window.read(host).alert[2][1] === refused.message, refused.message.length > 0, window.read(host).box]
    // No readings is a statement of its own. Work that returns nothing has mounted what it meant to.
    seen.nothing = [await placeholder.until(async () => null), placeholder.state, window.read(host).status[1][1]]
    seen.silent = [await placeholder.until(async () => {}), placeholder.state]
    const thrown = new RangeError("Too many readings")
    let caught
    try { await placeholder.until(() => { throw thrown }) } catch (error) { caught = error }
    seen.thrown = [caught === thrown, placeholder.state, window.read(host).alert[2][1]]
    placeholder.dispose()
    host.remove()
    return seen
  })
  assert.deepEqual(mounted, {
    during: ["loading", [600, 400]], after: ["hidden", [1, 1], [], 2, "hidden", true, "function"], later: ["error", 3, [600, 400], true],
    refused: ["error", true, true, true, [600, 400]], nothing: [null, "empty", "No data"], silent: [undefined, "hidden"], thrown: [true, "error", "Too many readings"]
  })

  // A chart's elements can arrive before its promise settles, and a later statement outranks work that is still out.
  const handoff = await page.evaluate(async () => {
    const { host, placeholder } = window.stand({ title: "Orders by day", size: { width: 300, height: 160 } })
    const seen = {}
    let settle
    const work = placeholder.until(new Promise(done => { settle = done }))
    host.append(document.createElement("canvas"))
    await window.tick()
    seen.early = [placeholder.state, window.read(host).box]
    settle("chart")
    seen.settled = [await work, placeholder.state, window.read(host).box]
    // Elements the placeholder adds for itself are not a chart arriving.
    placeholder.until(new Promise(() => {}))
    await window.tick()
    seen.own = [placeholder.state, window.read(host).box]
    let finish, fail
    const slow = placeholder.until(new Promise(done => { finish = done }))
    placeholder.empty("No orders in these days")
    finish("late chart")
    seen.stale = [await slow, placeholder.state, window.read(host).status[1][1]]
    const doomed = placeholder.until(new Promise((_, reject) => { fail = reject }))
    placeholder.hide()
    fail(new Error("Too late to matter"))
    try { await doomed } catch (error) { seen.staleFailure = [error.message, placeholder.state, window.read(host).alert.length] }
    // After it is put away, work that was out settles without a word.
    const last = placeholder.until(new Promise(done => { finish = done }))
    placeholder.dispose()
    finish("after")
    seen.afterDispose = [await last, host.querySelector("[data-chart-placeholder]")]
    host.remove()
    return seen
  })
  assert.deepEqual(handoff, {
    early: ["loading", [1, 1]], settled: ["chart", "hidden", [1, 1]], own: ["loading", [300, 160]], stale: ["late chart", "empty", "No orders in these days"],
    staleFailure: ["Too late to matter", "hidden", 0], afterDispose: ["after", null]
  })

  // A framework component mounts through one attachment, which states a refused mount in its own element.
  // Beside it the placeholder covers the wait, and an event after either is put away does no harm.
  const framework = await page.evaluate(async () => {
    const { attachFeedChart, mountPlot } = await import("/package/framework.mjs")
    const data = [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 5 }], request = { title: "Orders by day" }
    const seen = {}
    const wire = rows => {
      const { host, placeholder } = window.stand({ title: "Orders by day", size: { width: 300, height: 160 } })
      const element = document.createElement("div")
      host.after(element)
      const log = []
      let settle
      const settled = new Promise(done => { settle = done })
      const detach = attachFeedChart(element, mountPlot, { request, data: rows },
        chart => { log.push(chart ? "chart" : "none"); chart ? placeholder.hide() : placeholder.loading(); settle() },
        error => { log.push("error"); placeholder.hide(); settle(error) })
      return { host, element, placeholder, log, settled, detach }
    }
    const good = wire(data)
    seen.waiting = [good.placeholder.state, window.read(good.host).box, good.element.querySelectorAll("canvas, svg").length]
    await good.settled
    seen.arrived = [good.placeholder.state, window.read(good.host).box, good.element.querySelectorAll("canvas, svg").length > 0]
    // The component is asked for another chart, so its chart goes and the wait is said again.
    good.detach()
    seen.between = [good.log, good.placeholder.state, window.read(good.host).status[1][1]]
    // The page puts the placeholder away before the component lets go of its chart.
    const order = wire(data)
    await order.settled
    order.placeholder.dispose()
    order.detach()
    seen.order = [order.log, order.placeholder.state, order.host.children.length]
    const refused = wire([...data, data[0]])
    const error = await refused.settled
    const said = refused.element.querySelector("[role=alert]")
    seen.refused = [refused.log, refused.placeholder.state, said.textContent === error.message, error.message.length > 0, window.read(refused.host).alert]
    refused.detach()
    for (const { host, element, placeholder } of [good, order, refused]) { placeholder.dispose(); host.remove(); element.remove() }
    return seen
  })
  assert.deepEqual(framework, {
    waiting: ["loading", [300, 160], 0], arrived: ["hidden", [1, 1], true], between: [["chart", "none"], "loading", "Loading"],
    order: [["chart", "none"], "hidden", 0], refused: [["error"], "hidden", true, true, []]
  })

  // A reader who asked for stillness gets still bars.
  await page.emulateMedia({ reducedMotion: "reduce" })
  const still = await page.evaluate(() => {
    const { host, placeholder } = window.stand({ title: "Orders by day" })
    const result = [window.read(host).bars, window.read(host).moving]
    placeholder.dispose()
    host.remove()
    return result
  })
  assert.deepEqual(still, [true, 0])
  await page.emulateMedia({ reducedMotion: "no-preference" })

  // All three statements, on a light page and a dark one, beside a mounted chart.
  await page.evaluate(async () => {
    const data = [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 5 }]
    for (const style of ["margin-bottom:24px", "margin-bottom:24px;padding:12px;background:#101418;color:#dce2e8"]) {
      window.stand({ title: "Orders by day", size: { width: 400, height: 160 } }, style)
      window.stand({ title: "Orders by week", size: { width: 400, height: 160 }, state: "empty" }, style)
      window.stand({ title: "Orders by month", size: { width: 400, height: 160 } }, style).placeholder.failed(new Error("Reading outside the extent"))
    }
    const { host, placeholder } = window.stand({ title: "Orders by year", size: { width: 400, height: 300 } })
    await placeholder.until(window.mountPlot(host, { data, title: "Orders by year", plot: { width: 400, height: 240 } }))
  })
  await auditMountedChart(page, "main")
  console.log(browserEngine + " held a chart's room while it loaded, said loading, empty and failed in ink and to assistive technology, made way for a mounted chart, kept a refused mount's reason, covered the wait beside a framework attachment, ignored stale work, stayed still on request, and checked sizes, words, ink and refusals.")
}, pkg)
