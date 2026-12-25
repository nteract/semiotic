import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, binary, ...rest] = process.argv.slice(2)
assert.ok(tarball && binary && !rest.length,
  "Usage: node scripts/check-snapshot-player.mjs <snapshot.tgz> <native compiler>")
const pkg = "@semiotic-experiment/snapshot"
const sample = JSON.parse(readFileSync(new URL("../examples/snapshot-compile.json", import.meta.url), "utf8"))
function compile(request) {
  return execFileSync(resolve(binary), ["compile"], { input: JSON.stringify(request), encoding: "utf8" })
}
const variants = compile({ ...sample, spatialNavigation: true })
const { variants: widths, ...single } = sample
const fixed = compile({ ...single, viewportPolicy: "fixed" })
const scaled = compile({ ...single, viewportPolicy: "scale" })
const recycled = compile({ ...single, viewportPolicy: "scale", source: { ...sample.source,
  rows: [{ id: 5, x: 90, y: 42 }] } })
const firstBundle = JSON.parse(variants)
const expected = firstBundle.payload
const rows = expected.semantics.rows.map(row => [row.id, row.x, row.y].map(v => v === null ? "Missing" : String(v)))

async function screenPoint(page, variant, id, dx = 0, dy = 0) {
  const [, x, y] = variant.marks.find(point => point[0] === id)
  const { viewport, plotRect } = variant.presentation
  const box = await page.locator("#first [data-snapshot-plot] > :first-child").boundingBox()
  return { x: box.x + (plotRect.x + x + dx) / viewport.width * box.width,
    y: box.y + (plotRect.y + y + dy) / viewport.height * box.height }
}

async function settleWidth(element, width) {
  await element.evaluate(async (el, width) => {
    el.style.width = width + "px"
    // The ResizeObserver may publish its new viewport on the following frame.
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))
  }, width)
}

async function checkAnchor(tip, point, plot) {
  const box = await tip.boundingBox()
  assert.ok(box, "A tooltip is displayed")
  const distance = Math.hypot(Math.max(0, box.x - point.x, point.x - box.x - box.width),
    Math.max(0, box.y - point.y, point.y - box.y - box.height))
  assert.ok(distance < 30, "Tooltip stays anchored to its mark")
  const frame = await plot.boundingBox()
  assert.ok(box.x >= frame.x - 1 && box.x + box.width <= frame.x + frame.width + 1)
  assert.ok(box.y >= frame.y - 1 && box.y + box.height <= frame.y + frame.height + 1)
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer, wasmRequests }) => {
  const listing = execFileSync("tar", ["-tzf", resolve(tarball)], { encoding: "utf8" }).split("\n")
  assert.deepEqual(listing.filter(p => /\.wasm$|\/(worker|runtime|engine|wasm|animation|motion-asset)(?:-entry)?\.js$/.test(p)), [])
  const manifest = JSON.parse(readFileSync(join(consumer, "node_modules", pkg, "package.json"), "utf8"))
  assert.deepEqual(manifest.dependencies ?? {}, {})
  const blocked = []
  await page.route(/\.wasm(?:[?#]|$)|(?:\/(?:engine|worker|runtime)(?:-entry)?\.js$)|\/(?:scatter|static)-host\//, route => {
    blocked.push(route.request().url())
    return route.abort()
  })
  await page.evaluate(() => Object.defineProperty(globalThis, "WebAssembly", { value: undefined }))
  const mounts = await page.evaluate(async ({pkg, fixed}) => {
    const { mountSnapshot } = await import(pkg)
    const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame, RealObserver = window.ResizeObserver
    let registrations = 0, id = 0
    const frames = new Map()
    const opened = []
    try {
      window.requestAnimationFrame = fn => { frames.set(++id, fn); return id }
      window.cancelAnimationFrame = id => { frames.delete(id) }
      window.ResizeObserver = class extends RealObserver {
        observe(element, options) { registrations++; super.observe(element, options) }
      }
      for (const host of ["#first", "#second"]) opened.push(await mountSnapshot(document.querySelector(host), fixed))
      const before = registrations
      opened[0].dispose()
      for (const callback of [...frames.values()]) callback(performance.now())
      return [before, registrations]
    } finally {
      for (const session of opened) session.dispose()
      window.ResizeObserver = RealObserver
      window.requestAnimationFrame = request
      window.cancelAnimationFrame = cancel
    }
  }, {pkg, fixed})
  assert.deepEqual(mounts, [0,1], "Concurrent mounts defer observer registration and cancel it on early disposal")
  for (const renderer of ["svg", "canvas"]) {
    await page.evaluate(async ({ pkg, input, fixed, renderer }) => {
      const { mountSnapshot } = await import(pkg)
      const left = document.querySelector("#first")
      left.style.width = "650px"
      const right = document.querySelector("#second")
      right.style.width = "200px"
      window.mountSnapshot = mountSnapshot
      window.life = new AbortController()
      window.callback = []
      window.events = []
      window.session = await mountSnapshot(left, input, { ...(renderer === "svg" && { renderer }), signal: window.life.signal, onChange: state => window.callback.push(state) })
      window.unsubscribe = window.session.subscribe(state => window.events.push(state))
      window.other = await mountSnapshot(right, fixed, { renderer })
    }, { pkg, input: variants, fixed, renderer })
    const root = page.locator("#first")
    const plot = root.locator("[data-snapshot-plot]")
    const tip = root.getByRole("tooltip", { includeHidden: true })
    const image = root.getByRole("img", {name: "Morning bike trips", exact: true})
    assert.equal(await image.getAttribute("aria-description"), "4 of 5 records plotted. 1 omitted.")
    assert.equal(await root.getByRole("table", {name: "Morning bike trips data"}).count(), 1)
    if (renderer === "svg") assert.equal(await plot.locator('[data-layer="labels"] text').first().evaluate(el => getComputedStyle(el).fontFamily), "sans-serif")
    assert.deepEqual(await page.evaluate(() => window.session.capabilities()), expected.manifest.capabilities)
    assert.deepEqual(await root.locator("thead th").allTextContents(), ["Record ID", "Distance (km)", "Travel time (min)"])
    assert.deepEqual(await root.locator("tbody tr").evaluateAll(trs => trs.map(tr => [...tr.cells].map(td => td.textContent))), rows)
    assert.equal(await page.locator("#second [data-snapshot-plot]").evaluate(el => el.offsetWidth),
      JSON.parse(fixed).payload.variants[0].presentation.viewport.width, "Fixed viewport retains native width")

    const wide = expected.variants.at(-1)
    const narrow = expected.variants[0]
    const inspect = () => page.evaluate(() => window.session.semanticScene())
    const pageData = await inspect()
    const authored = { version: 3, capacity: sample.source.rows.length, plot: wide.plot,
      title: sample.title, axes: sample.axes, seriesLabel: sample.seriesLabel,
      commands: [{ op: "replace", expectedRevision: 0, rows: sample.source.rows }] }
    const nativeScene = JSON.parse(execFileSync(resolve(binary), ["semantics"], { input: JSON.stringify(authored) }))
    assert.deepEqual(pageData, { ...nativeScene, sourceRevision: sample.source.sourceRevision })
    await plot.press("Escape")
    assert.ok(await tip.isHidden())
    const center = await screenPoint(page, wide, 5)
    await page.mouse.move(center.x, center.y)
    assert.deepEqual((await tip.innerText()).split("\n"), ["5", "Distance (km): 3", "Travel time (min): 17"], "Topmost coincident mark")
    await page.mouse.click(center.x, center.y)
    const selected = await page.evaluate(() => window.session.state())
    assert.equal(selected.selected, 5)
    assert.equal(selected.focused, 5)
    assert.equal(selected.hovered, 5)
    assert.equal(selected.sourceRevision, 17)
    assert.equal(await page.evaluate(() => window.other.state().selected), null)
    if (renderer === "svg") assert.equal(await plot.locator("circle[data-record-id='5']").getAttribute("data-selected"), "true")
    else assert.ok(await plot.locator("canvas").evaluate((canvas, v) => {
      const [, x, y] = v.marks.find(([id]) => id === 5)
      const { plotRect, legend, viewport } = v.presentation
      const cx = (plotRect.x + x) * canvas.width / viewport.width
      const cy = (plotRect.y + y) * canvas.height / viewport.height
      // A ring centered between device pixels has antialiased edges. Inspect
      // the entire mark for solid outline ink rather than one boundary pixel.
      const radius = Math.ceil((legend.radius + 1) * canvas.width / viewport.width)
      const data = canvas.getContext("2d").getImageData(Math.floor(cx) - radius,
        Math.floor(cy) - radius, radius * 2 + 1, radius * 2 + 1).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 18 && data[i + 1] === 29 && data[i + 2] === 40 && data[i + 3] === 255) return true
      }
      return false
    }, wide), "Canvas paints selected outline")

    await root.evaluate(el => { el.style.width = "330px" })
    await page.waitForFunction(id => window.session.state().variantId === id, narrow.id)
    assert.equal(await page.evaluate(() => window.session.state().selected), 5)
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute("data-snapshot-plot")), true)
    const after = await screenPoint(page, narrow, 5)
    await page.mouse.move(after.x, after.y)
    assert.match(await tip.innerText(), /^5\nDistance/)
    await checkAnchor(tip, after, plot)
    // Escape with focus outside the player closes the tooltip and keeps the selection.
    await page.evaluate(() => document.activeElement.blur())
    await page.mouse.move(0, 0)
    await page.mouse.move(after.x, after.y)
    await tip.waitFor({state:"visible"})
    await page.keyboard.press("Escape")
    await tip.waitFor({state:"hidden"})
    assert.deepEqual(await page.evaluate(() => { const s = window.session.state(); return [s.selected, s.hovered] }), [5, null])
    await page.mouse.move(0, 0)
    await tip.waitFor({state:"hidden"})
    // A mark on the plot's edge is whole, so its outer half is hit. Nothing
    // is hit past the compiled clip.
    const overhang = await screenPoint(page, narrow, 1, -1.5, 0)
    await page.mouse.move(overhang.x, overhang.y)
    assert.match(await tip.innerText(), /^1\nDistance/)
    const outside = await screenPoint(page, narrow, 1, -narrow.presentation.markBleed - 1.5, 0)
    await page.mouse.move(outside.x, outside.y)
    await tip.waitFor({state:"hidden"})
    await plot.press("Home")
    assert.match(await tip.innerText(), /^1\nDistance/)
    await plot.press("ArrowRight")
    assert.match(await tip.innerText(), /^2\nDistance/)
    await plot.press("Escape")
    assert.equal(await page.evaluate(() => window.session.state().selected), null)
    assert.ok(await tip.isHidden())

    const checks = await page.evaluate(async ({selected, recycled, scaled}) => {
      const s = window.session
      const before = s.state()
      const rejections = ["append", "filter", "resizeViewport", "setDomain", "replace", "clear"].map(op => s.dispatch({op}))
      const missing = s.dispatch({op:"select", id:3})
      const bad = s.dispatch({op:"select", id:1, extra:5})
      const stale = s.dispatch({op:"select", id:5, target:selected})
      const stable = s.state()
      const failure = await s.replace("broken input").then(() => "success", error => error.name)
      const preserved = s.state()
      const cancel = new AbortController()
      const canceled = s.replace(recycled, {signal:cancel.signal}).then(() => "success", e => e.name)
      cancel.abort()
      const abort = await canceled
      const unchanged = s.state()
      s.dispatch({op:"select", id:5})
      const older = s.replace(scaled).then(() => "success", e => e.name)
      await s.replace(recycled)
      return {before, rejections, missing, bad, stale, stable, failure, preserved, abort, unchanged,
        older:await older, now:s.state(), late:s.dispatch({op:"select",id:5,target:before})}
    }, {selected, recycled, scaled})
    for (const item of checks.rejections) assert.deepEqual(item, {error:"unsupported-capability"})
    assert.deepEqual(checks.missing, {error:"ineligible-id"})
    assert.deepEqual(checks.bad, {error:"invalid-command"})
    assert.deepEqual(checks.stale, {error:"stale-owner"})
    assert.deepEqual(checks.before, checks.stable)
    assert.notEqual(checks.failure, "success")
    assert.deepEqual(checks.before, checks.preserved)
    assert.equal(checks.abort, "AbortError")
    assert.deepEqual(checks.before, checks.unchanged)
    assert.equal(checks.older, "AbortError")
    assert.deepEqual(checks.late, {error:"stale-owner"})
    assert.notEqual(checks.now.artifactId, checks.before.artifactId)
    assert.equal(checks.now.sourceRevision, checks.before.sourceRevision)
    assert.equal(checks.now.selected, null)
    assert.equal(checks.now.focused, null)
    assert.equal(checks.now.hovered, null)
    assert.deepEqual(await root.locator("tbody td").allTextContents(), ["5","90","42"])

    await page.evaluate(input => window.session.replace(input), scaled)
    assert.deepEqual(await page.evaluate(() => window.session.capabilities()), JSON.parse(scaled).payload.manifest.capabilities)
    const singleView = JSON.parse(scaled).payload.variants[0]
    const cursor = await screenPoint(page, singleView, 5)
    await page.mouse.click(cursor.x, cursor.y)
    const failed = await page.evaluate(async () => {
      const before = window.session.state()
      const describedBy = document.activeElement.getAttribute("aria-describedby")
      let rejected = false
      try { await window.session.replace("invalid") } catch { rejected = true }
      return {rejected, before, after:window.session.state(), describedBy, afterDescription:document.activeElement.getAttribute("aria-describedby")}
    })
    assert.equal(failed.rejected, true)
    assert.deepEqual(failed.before, failed.after)
    assert.ok(failed.describedBy)
    assert.equal(failed.describedBy, failed.afterDescription)
    await settleWidth(root, 480)
    assert.ok(await tip.isHidden(), "A stationary pointer no longer hits the mark after scale")
    assert.equal(await page.evaluate(() => window.session.state().selected), 5)
    const moved = await screenPoint(page, singleView, 5)
    await page.mouse.move(moved.x, moved.y)
    assert.match(await tip.innerText(), /^5\nDistance \(km\): 3\nTravel time \(min\): 17$/)
    await checkAnchor(tip, moved, plot)
    await plot.press("Home")
    await settleWidth(root, 210)
    assert.equal(await page.evaluate(() => window.session.state().focused), 1)
    await checkAnchor(tip, await screenPoint(page, singleView, 1), plot)
    assert.equal(await plot.getAttribute("aria-describedby"), await tip.getAttribute("id"))

    const ownedFocus = await page.evaluate(async input => {
      const cell = document.querySelector("#first tbody td")
      cell.tabIndex = -1
      cell.focus()
      const blurred = window.session.state()
      await window.session.replace(input)
      const restored = document.activeElement.hasAttribute("data-snapshot-plot")
      const outside = document.querySelector("#keep")
      outside.tabIndex = -1
      outside.focus()
      await window.session.replace(input)
      return {blurred, restored, outside:document.activeElement === outside,
        events:window.events, callback:window.callback, frozen:Object.isFrozen(window.session.capabilities())}
    }, recycled)
    assert.equal(ownedFocus.blurred.focused, null)
    assert.equal(ownedFocus.blurred.hovered, null)
    assert.equal(ownedFocus.blurred.selected, 1)
    assert.ok(ownedFocus.restored && ownedFocus.outside && ownedFocus.frozen)
    assert.deepEqual(ownedFocus.events, ownedFocus.callback)
    assert.ok(ownedFocus.events.some(event => event.hovered === 5 && event.focused === null))
    assert.ok(ownedFocus.events.some(event => event.variantId === narrow.id && event.focused === 5))
    const subscriptions = await page.evaluate(() => {
      window.unsubscribe()
      window.unsubscribe()
      const n = window.events.length, m = window.callback.length
      window.session.dispatch({op:"select", id:5})
      window.session.dispatch({op:"select", id:5})
      return [window.events.length - n, window.callback.length - m]
    })
    assert.deepEqual(subscriptions, [0, 1], "Unsubscription and duplicate selections do not emit extra events")

    const big = compile({ ...single, spatialNavigation: true, viewportPolicy: "scale",
      source: { ...single.source, rows: Array.from({length: 1003}, (_, id) => ({ id, x: 1003-id, y: id })) } })
    await page.evaluate(wire => window.session.replace(wire), big)
    const changedGeneration = await page.evaluate(async ({pkg,wire}) => {
      const { observeSemanticPages } = await import(pkg)
      const pages = observeSemanticPages(window.session, {pageSize: 25})
      await pages.next()
      await window.session.replace(wire)
      try { await pages.next(); return false } catch { return true }
    }, {pkg, wire:big})
    assert.ok(changedGeneration, "a replacement with identical source revision still starts a new observation generation")
    await root.getByRole("button", { name: "Next rows" }).click()
    assert.equal(await root.locator("tbody tr").count(), 100)
    assert.equal(await root.locator("tbody td").first().textContent(), "100")
    assert.equal(await page.evaluate(() => window.session.semanticScene(1000, 100).table.rows.length), 3)
    const disposed = await page.evaluate(async input => {
      const s = window.session
      const late = s.replace(input).then(() => "success", e => e.name)
      window.life.abort()
      s.dispose()
      window.other.dispose()
      const c = new AbortController()
      const pending = window.mountSnapshot(document.querySelector("#first"), input, { signal:c.signal }).then(() => "success", e => e.name)
      c.abort()
      return {replace: await late, mount: await pending, receipt:s.dispatch({op:"select",id:null})}
    }, variants)
    assert.deepEqual(disposed, {replace:"AbortError",mount:"AbortError",receipt:{error:"disposed"}})
    assert.equal(await page.locator("[data-semiotic-snapshot]").count(), 0)
    assert.equal(await page.locator("#keep").textContent(), "Consumer content")
  }
  assert.deepEqual(wasmRequests, [])
  assert.deepEqual(blocked, [])
  console.log(`Packed snapshot SVG/Canvas playback, variants, selection, tooltip, lifecycle and engine-free graph passed in ${browserEngine}.`)
}, pkg)
