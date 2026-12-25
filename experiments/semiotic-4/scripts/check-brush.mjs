// A brush has to mean the same thing to the reader who draws it and to the
// application that reads it: an extent in the units of the chart's axes, asked
// for where the request describes the axis, set by a drag, by keys or by
// `brush()`, reported by `state()` and `onChange`, kept through new data,
// sizes and looks, and never in the way of reading the marks under it.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { fit, spanFraction, spanMotion, spanStep, spanValue } from "../packages/host-core/dist/core/span.js"
import { createLinkedSelection } from "../packages/stream-primitives/linked.mjs"
import { chartFeedRequest, furnishedCharts, recordCharts } from "./chart-feed-requests.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, staticHost, scatterHost] = process.argv.slice(2)
assert.ok(tarball && staticHost && scatterHost, "Pass the chart-feeds, static-host and scatter-host tarballs")
const scope = "@semiotic-experiment/", pkg = scope + "chart-feeds"
// The line, bar and scatterplot mounts come from their own packages and take the same brush.
const extras = [["static-host", staticHost], ["scatter-host", scatterHost]].map(([name, tarball]) => ({ name: scope + name, specifier: scope + name, tarball }))

// An end that is held moves and the other stays, unless there is no room. A span that is not held keeps its width.
assert.deepEqual([fit([2, 9], 0, 10, 1, "start"), fit([9.5, 9], 0, 10, 1, "start"), fit([3, 12], 0, 10, 1, "end"), fit([3, 3], 0, 10, 1, "end"),
  fit([8, 12], 0, 10, 1), fit([-3, 1], 0, 10, 1), fit([4, 4], 0, 10, 2), fit([-5, 50], 0, 10, 1)],
[[2, 9], [8, 9], [3, 10], [3, 4], [6, 10], [0, 4], [4, 6], [0, 10]])
const limit = 2 ** 1023
// Reconstructing the left end as hi - (hi - lo) would round to -Infinity.
const low = -Number.MAX_VALUE, high = -1.5 * 2 ** 971
assert.deepEqual(fit([low, 0], low, high, 1), [low, high])
const wide = spanMotion({ lo: -1.5 * limit, hi: 1.5 * limit, least: 1 }, [-limit, limit], n => n)
assert.deepEqual(wide.move("range", 1.5 * limit, -limit), [-0.5 * limit, 1.5 * limit])
assert.deepEqual(wide.center(-limit), [-1.5 * limit, 0.5 * limit])
assert.deepEqual(fit([-limit, limit], -limit, limit, 0), [-limit, limit])
assert.deepEqual(fit([-1.5 * limit, limit], -limit, limit, 0), [-limit, limit])
assert.deepEqual(fit([-1.5 * limit, limit], -limit, 1.5 * limit, 0), [-limit, 1.5 * limit])
assert.deepEqual([spanFraction(0, -limit, limit), spanValue(-limit, limit, 0.5), spanStep(-limit, limit, 4)], [0.5, 0, limit / 2])

// What a chart reports as brushed is what a linked selection takes as a clause: one interval for each field.
const orders = [{ day: 1, amount: 4 }, { day: 2, amount: 9 }, { day: 3, amount: 2 }, { day: 4, amount: 7 }]
const linked = createLinkedSelection("orders")
const brushedDays = brushed => linked.update({ clauses: { days: brushed && { day: { min: brushed.x[0], max: brushed.x[1] } } } })
brushedDays({ x: [2, 3] })
assert.deepEqual(orders.filter(linked.state().matches).map(order => order.day), [2, 3])
brushedDays(null)
assert.equal(orders.filter(linked.state().matches).length, 4)

const points = [["a", 1, 2, "North"], ["b", 2, 9, "South"], ["c", 3, 4, "North"], ["d", 8, 1, "East"], ["e", 5, 5, "South"]]
const bubbles = (scale = 1, shift = 0) => ({ rows: points.map(([id, x, y, category]) => ({ id, x: x * scale + shift, y: y * scale + shift, size: x + y, category })) })
const bars = { series: ["Day", "Night"], rows: [{ id: "North", values: [4, 9] }, { id: "South", values: [12, 3] }, { id: "East", values: [7, 30] }] }
const visits = [1, 2, 2, 3, 3, 3, 4, 7, 8, 9.5].map((v, i) => ({ id: "r" + i, v, w: i }))
/** Both axes brushed: one rectangle. */
const both = { x: { brush: true }, y: { brush: true } }

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountBubble, mountGroupedBar, mountHistogram, mountMultiAxisLine, mountParallelCoordinates, mountWaterfall } from "${pkg}"
      import type { AxisRequest, BrushRequest, ChartState } from "${pkg}"
      import { mountChart, mountConnectedScatterplot, mountLine } from "${scope}static-host"
      import { mountScatterplot } from "${scope}scatter-host"
      // @ts-expect-error A brush is asked for on an axis of the request. Nothing attaches one to a mounted chart.
      import { chartBrush } from "${pkg}"
      declare const host: HTMLElement
      const how: BrushRequest = { step: 1, largeStep: 5, snap: true, minSpan: 2, extent: [1, 2] }
      const axis: AxisRequest = { label: "Days", brush: how }
      const heard = (state: ChartState) => {
        const span: readonly [number, number] | undefined = state.brushed?.x
        const held: boolean = state.brushing
        const out: readonly string[] = state.hidden
        void [span, held, out]
      }
      const line = mountLine(host, { data: [{ x: 1, y: 2 }], axes: { x: { label: "Days", brush: how } } }, { format: { x: day => "day " + day }, onChange: heard })
      await line.ready
      line.brush({ x: [1, 2] })
      const start: number | undefined = line.state().brushed?.x[0]
      mountChart(host, { version: 4, chart: "bar", plot: { width: 200, height: 100 }, title: "Bars", axes: { y: { brush: true } }, rows: [] }).brush(null)
      mountConnectedScatterplot(host, { data: [{ id: "a", x: 1, y: 2 }], axes: { x: { brush: true }, y: { brush: true } } }).brush({ x: [1, 2], y: [1, 2] })
      const dots = await mountScatterplot(host, { data: [{ x: 1, y: 2 }], axes: { x: { brush: true }, y: { brush: { minSpan: 1 } } } }, { onChange: heard })
      dots.brush({ x: [1, 2], y: [1, 2] })
      const bubble = await mountBubble(host, { data: { rows: [{ id: "a", x: 1, y: 2, size: 3 }] },
        axes: { x: axis, y: { brush: { extent: [1, 2] } } } }, { onChange: heard })
      bubble.brush({ x: [1, 2], y: [1, 2] })
      bubble.brush(null)
      const held: boolean = bubble.state().brushing
      const across = await mountGroupedBar(host, { data: { series: ["Day"], rows: [{ id: "North", values: [4] }] },
        axes: { y: { label: "Visits", brush: { minSpan: 2 } } }, legend: { interaction: "filter" } })
      const low: number | undefined = across.state().brushed?.y[0]
      const out: readonly string[] = across.state().hidden
      await mountHistogram(host, { xField: "v", x: { bins: 5 }, axes: { x: { brush: { snap: false } } } })
      await mountWaterfall(host, { data: [{ id: "Open", value: 4 }], axes: { y: { brush: true } } })
      await mountMultiAxisLine(host, { data: { series: ["Orders", "Rate"], rows: [{ id: "Mon", values: [4, 0.5] }] }, axes: { y: { brush: true }, y2: { label: "Rate", brush: true } } })
      const measures = await mountParallelCoordinates(host, { dimensions: [{ name: "Hours", domain: [0, 10] }, { name: "Visits", domain: [0, 10] }], axes: { y: { brush: true } } })
      measures.brush({ Hours: [1, 2] })
      const hours: readonly [number, number] | undefined = measures.state().brushed?.Hours
      void [start, held, low, out, hours]
      // @ts-expect-error A brush is named by its axis and has no label of its own.
      const named: BrushRequest = { label: "Orders" }
      // @ts-expect-error An axis is brushed or not, or says how.
      const worded: AxisRequest = { brush: "x" }
      // @ts-expect-error A label is said on its axis.
      await mountBubble(host, { data: { rows: [] }, labels: { xLabel: "Days" } })
      // @ts-expect-error What a legend's entries do is said on the legend.
      await mountGroupedBar(host, { data: { series: [], rows: [] }, legendInteraction: "filter" })
      // @ts-expect-error Every measure is brushed from the y axis. None is named beside it.
      await mountParallelCoordinates(host, { dimensions: [], axis: "Hours" })
      // @ts-expect-error A span has two ends.
      bubble.brush({ x: [1] })
      // @ts-expect-error What is brushed is read from the state and set with brush().
      bubble.state().brushed!.x[0] = 2
      void [named, worded, chartBrush]
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  page.on("pageerror", error => { throw error })
  await page.evaluate(async ([pkg, scope]) => {
    const feeds = window.feeds = await import(pkg), main = document.querySelector("main")
    window.hosts = { ...await import(scope + "static-host"), ...await import(scope + "scatter-host") }
    window.charts = {}
    window.events = {}
    const targets = {}, ranges = {}
    window.stand = (name, width) => {
      const host = main.appendChild(document.createElement("div"))
      host.id = name
      // Each chart's table disclosure stays a finger's width from the brush ends of the next.
      host.style.cssText = "margin:0 0 28px" + (width ? ";width:" + width + "px" : "")
      return host
    }
    /** Each change of what is brushed, and whether a drag was under way, as the chart's `onChange` heard it. */
    window.hears = name => {
      const events = window.events[name] = []
      let last = [null, false]
      return state => {
        if (state.brushed === last[0] && state.brushing === last[1]) return
        last = [state.brushed, state.brushing]
        events.push(last)
      }
    }
    window.mount = async (name, mount, request, options, width) =>
      window.charts[name] = await feeds[mount](window.stand(name, width), { title: name, plot: { width: 260, height: 180 }, ...request },
        { ...options, onChange: window.hears(name) })
    /** The line, bar and scatterplot hosts. Three of them return before they are drawn. */
    window.host = async (name, mount, request, options, width = 520) => {
      const chart = window.charts[name] = await window.hosts[mount](window.stand(name, width), request, { ...options, onChange: window.hears(name) })
      await chart.ready
      return chart
    }
    window.refused = attempt => {
      try { attempt() } catch (error) { return error.constructor.name + ": " + error.message }
      return "accepted"
    }
    /** What a mount says of a request it cannot draw. A refused mount leaves nothing on the page. */
    window.declined = async (mount, request, from = feeds) => {
      const host = main.appendChild(document.createElement("div"))
      let chart
      try {
        chart = await from[mount](host, request)
        await chart.ready
        return "accepted"
      } catch (error) {
        return error.constructor.name + ": " + error.message + (chart || !host.childElementCount ? "" : ", and left " + host.childElementCount + " behind")
      } finally {
        chart?.dispose()
        host.remove()
      }
    }
    /** One of a chart's brushes: the first, the one at an index, or the one with this name. */
    window.groupOf = (name, which = 0) => {
      const groups = Array.from(document.querySelectorAll("#" + name + " [data-chart-brush]"))
      return typeof which === "number" ? groups[which] : groups.find(group => group.getAttribute("aria-label") === which)
    }
    /** The element a drag begins on: the one the brush puts its styles on. */
    window.targetOf = name => targets[name] ??= Array.from(document.querySelectorAll("#" + name + " *"))
      .find(node => node.style.touchAction && !node.closest("[data-chart-brush]"))
    /**
     * Where a brush's axes stand on the page. Each end of a brush is a slider
     * that says its value and is drawn at it, and with nothing brushed the
     * ends stand on the ends of the axis.
     */
    window.scale = (name, which) => {
      const group = window.groupOf(name, which), rect = group.getBoundingClientRect(), box = group.querySelector("[data-brush-part=range]").getBoundingClientRect()
      const found = { rect, box }
      for (const dim of group.dataset.chartBrush) {
        const [start, end] = ["start", "end"].map(side => group.querySelector("[data-brush-part=" + dim + "-" + side + "]"))
        const lo = +start.getAttribute("aria-valuemin"), hi = +end.getAttribute("aria-valuemax")
        const origin = dim === "x" ? rect.left : rect.top, size = dim === "x" ? rect.width : rect.height, key = [name, which, dim].join("/")
        if (group.dataset.brushed === "false" || !ranges[key]) {
          const share = node => {
            const pill = node.firstElementChild.getBoundingClientRect()
            return ((dim === "x" ? pill.left + pill.right : pill.top + pill.bottom) / 2 - origin) / size
          }
          const a = +start.getAttribute("aria-valuenow"), b = +end.getAttribute("aria-valuenow"), p = share(start), q = share(end)
          ranges[key] = [lo, hi].map(value => p + (value - a) / (b - a) * (q - p))
        }
        found[dim] = { lo, hi, from: origin + ranges[key][0] * size, to: origin + ranges[key][1] * size }
      }
      return found
    }
    /** Where a value stands on the page. Along an axis the brush does not run on, the number is a share of the plot. */
    window.spot = (name, x, y, which) => {
      // A pointer reaches only what is on the screen.
      document.getElementById(name).scrollIntoView({ block: "nearest" })
      const scale = window.scale(name, which)
      const along = (axis, value, start, length) => axis ? axis.from + (value - axis.lo) / (axis.hi - axis.lo) * (axis.to - axis.from) : start + value * length
      return [along(scale.x, x, scale.box.left, scale.box.width), along(scale.y, y, scale.box.top, scale.box.height)]
    }
    window.read = (name, which) => {
      const host = document.getElementById(name), group = window.groupOf(name, which), target = window.targetOf(name), state = window.charts[name].state()
      const place = node => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, top, bottom } }
      const box = group?.querySelector("[data-brush-part=range]")
      return { brushed: state.brushed, brushing: state.brushing, events: window.events[name].splice(0), shown: group ? group.style.display !== "none" : null,
        flag: group?.dataset.brushed, box: box && place(box), plot: group && place(group), edge: box && getComputedStyle(box).borderTopColor,
        sliders: group && Array.from(group.querySelectorAll("[role=slider]"), node => [node.getAttribute("aria-label"), +node.getAttribute("aria-valuemin"),
          +node.getAttribute("aria-valuemax"), +node.getAttribute("aria-valuenow"), node.getAttribute("aria-valuetext"), node.getAttribute("aria-orientation"), node.style.opacity]),
        focus: document.activeElement?.dataset.brushPart ?? null, cursor: target?.style.cursor ?? null, touch: target?.style.touchAction ?? null,
        state, tip: host.querySelector("[role=tooltip]:not([hidden])")?.textContent ?? null }
    }
    // Later presses say whether the brush took them for itself, and whether they went on to the page around the chart.
    const pressed = [], reached = new WeakSet()
    document.addEventListener("keydown", event => pressed.push(event), true)
    document.addEventListener("keydown", event => reached.add(event))
    window.presses = () => pressed.splice(0).map(event => [event.key, event.defaultPrevented, reached.has(event)])
  }, [pkg, scope])

  const read = (name, which) => page.evaluate(([name, which]) => window.read(name, which), [name, which])
  const spot = (name, x, y, which) => page.evaluate(([name, x, y, which]) => window.spot(name, x, y, which), [name, x, y, which])
  const hover = async (name, x, y, which) => page.mouse.move(...await spot(name, x, y, which))
  const drag = async (name, from, to, { steps = 6, hold = false, which, at = spot } = {}) => {
    // This precision suite runs in Chromium, where Playwright delivers fractional CSS pixels.
    // check-cross-highlights also exercises whole-pixel drags in Firefox and WebKit.
    const start = await at(name, ...from, which), end = await at(name, ...to, which)
    await page.mouse.move(...start)
    await page.mouse.down()
    await page.mouse.move(...end, { steps })
    if (!hold) await page.mouse.up()
  }
  /** The application sets what is brushed. The chart reports it once, as settled. */
  const set = async (name, brushed) => {
    const events = await page.evaluate(([name, brushed]) => {
      window.charts[name].brush(brushed)
      return window.events[name].splice(0)
    }, [name, brushed])
    assert.ok(events.length <= 1 && events.every(event => event[1] === false), "brush() is reported once and as settled: " + JSON.stringify(events))
  }
  const near = (actual, expected, message, slack = 1e-6) => {
    assert.equal(actual === null, expected === null, message + ": " + JSON.stringify(actual))
    for (const key of Object.keys(expected ?? {})) {
      assert.ok(actual[key], message + ": no " + key)
      for (const end of [0, 1]) assert.ok(Math.abs(actual[key][end] - expected[key][end]) <= slack, message + ": " + key + " " + JSON.stringify(actual[key]) + " is not " + JSON.stringify(expected[key]))
    }
    assert.deepEqual(Object.keys(actual ?? {}), Object.keys(expected ?? {}), message)
  }
  /** A drag is heard as it goes, each time with `brushing` true, and once more when it is let go. */
  const dragged = (events, message) => assert.ok(events.length > 1 && events.slice(0, -1).every(event => event[1] === true) && events.at(-1)[1] === false,
    message + ": " + JSON.stringify(events))
  /** The brush is drawn where its extent stands on the chart's own axes, and across the plot along an axis it does not run on. */
  const drawnAt = async (name, state, message, which, extent = state.brushed) => {
    const { x, y } = extent
    const across = x && [(await spot(name, x[0], 0, which))[0], (await spot(name, x[1], 0, which))[0]]
    const ends = y && [(await spot(name, 0, y[0], which))[1], (await spot(name, 0, y[1], which))[1]]
    // Measured where the chart now is: finding a value brings its chart onto the screen.
    const { box, plot } = await page.evaluate(([name, which]) => {
      const group = window.groupOf(name, which), place = node => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, top, bottom } }
      return { box: place(group.querySelector("[data-brush-part=range]")), plot: place(group) }
    }, [name, which])
    const [left, right] = across ?? [plot.left, plot.right], [top, bottom] = ends ? [Math.min(...ends), Math.max(...ends)] : [plot.top, plot.bottom]
    for (const [side, expected] of [["left", left], ["right", right], ["top", top], ["bottom", bottom]])
      assert.ok(Math.abs(box[side] - expected) <= 0.75, message + ": " + side + " " + box[side] + " is not " + expected)
  }
  /** Find a mark along a column of a chart brushed along x only, where a y is a share of the plot. */
  const hoverMark = async (name, x, id) => {
    for (let share = 0.02; share < 1; share += 0.02) {
      await hover(name, x, share)
      if (await page.evaluate(name => window.charts[name].state().hovered?.id, name) === id) return
    }
    assert.fail("No pointer in the column at " + x + " of " + name + " reads " + id)
  }

  // A chart of points whose request brushes both axes takes one rectangle. Nothing is brushed until a reader does.
  const mounted = await page.evaluate(async ([data, axes]) => {
    const chart = await window.mount("bubble", "mountBubble", { data, axes })
    const group = window.groupOf("bubble")
    return { role: group.getAttribute("role"), name: group.getAttribute("aria-label"), help: document.getElementById(group.getAttribute("aria-describedby")).textContent,
      dims: group.dataset.chartBrush, parts: Array.from(group.children, node => node.dataset.brushPart ?? node.tagName), pointer: group.style.pointerEvents,
      hidden: group.querySelector("[data-brush-part=range]").getAttribute("aria-hidden"), brushes: document.querySelectorAll("#bubble [data-chart-brush]").length,
      select: window.targetOf("bubble").style.userSelect, frozen: Object.isFrozen(chart.state()),
      // A brush is the request's and the chart's. Nothing attaches a second one, and its surface is not handed out.
      members: [typeof chart.brush, "brushSurface" in chart, "chartBrush" in window.feeds] }
  }, [bubbles(), both])
  assert.deepEqual(mounted, { role: "group", name: "Brush", help: "Arrow keys move an end. Shift with an arrow, Page Up and Page Down move further. " +
    "Home and End go to the limits. Escape clears the brush.", dims: "xy", parts: ["range", "x-start", "x-end", "y-start", "y-end", "SPAN"], pointer: "none", hidden: "true",
  brushes: 1, select: "none", frozen: true, members: ["function", false, false] })
  let state = await read("bubble")
  assert.deepEqual([state.brushed, state.brushing, state.flag, state.cursor, state.touch, state.events], [null, false, "false", "crosshair", "none", []])
  // The axes run from 1 to 8 over 236 pixels and from 1 to 9 over 156, and no end comes within a pixel of the other.
  assert.deepEqual(state.sliders, [["Brush x start", 1, 8 - 7 / 236, 1, "1", "horizontal", "0"], ["Brush x end", 1 + 7 / 236, 8, 8, "8", "horizontal", "0"],
    ["Brush y start", 1, 9 - 8 / 156, 1, "1", "vertical", "0"], ["Brush y end", 1 + 8 / 156, 9, 9, "9", "vertical", "0"]])

  // The marks are still read under a pointer, with a brush on the chart and without one.
  await hover("bubble", 3, 4)
  state = await read("bubble")
  assert.equal(state.state.hovered?.id, "c")
  assert.ok(state.tip?.includes("c"), "A hovered point is read: " + state.tip)

  // A drag across the plot draws the brush, in the units of both axes. The click that ends it selects nothing.
  await drag("bubble", [2, 3], [6, 7], { hold: true })
  state = await read("bubble")
  assert.equal(state.brushing, true, "A brush being drawn says so")
  await page.mouse.up()
  state = await read("bubble")
  near(state.brushed, { x: [2, 6], y: [3, 7] }, "A drawn brush")
  assert.deepEqual([state.flag, state.brushing, state.events.length, state.events[0][1]], ["true", false, 1, false])
  near(state.events[0][0], { x: [2, 6], y: [3, 7] }, "The end of a drag")
  assert.equal(state.state.selected, null)
  assert.ok(state.sliders.every(slider => slider[6] === "1"), "A brush shows its ends")
  await drawnAt("bubble", state, "A drawn brush")

  // Inside the brush a pointer still reads a mark and a click still selects it. Neither moves the brush.
  await hover("bubble", 5, 5)
  state = await read("bubble")
  assert.deepEqual([state.state.hovered?.id, state.cursor], ["e", "move"])
  await page.mouse.down()
  await page.mouse.up()
  state = await read("bubble")
  assert.deepEqual([state.state.selected?.id, state.events], ["e", []])
  near(state.brushed, { x: [2, 6], y: [3, 7] }, "A click inside a brush")
  await page.mouse.down()
  await page.mouse.up()
  assert.equal((await read("bubble")).state.selected, null)

  // The pointer says what a press would do: move the brush, take an edge or a corner, or draw another.
  const cursors = []
  for (const at of [[4, 5], [2, 5], [6, 5], [4, 7], [4, 3], [2, 7], [6, 3], [6, 7], [2, 3], [7.6, 1.4]]) {
    await hover("bubble", ...at)
    cursors.push((await read("bubble")).cursor)
  }
  assert.deepEqual(cursors, ["move", "ew-resize", "ew-resize", "ns-resize", "ns-resize", "nwse-resize", "nwse-resize", "nesw-resize", "nesw-resize", "crosshair"])

  // A drag inside moves it at its size, a drag on an edge moves that edge, and a corner moves two.
  await drag("bubble", [4, 5], [5, 5.5])
  state = await read("bubble")
  near(state.brushed, { x: [3, 7], y: [3.5, 7.5] }, "A moved brush")
  dragged(state.events, "A drag that moves a brush")
  await drag("bubble", [7, 5.5], [7.5, 5.5])
  near((await read("bubble")).brushed, { x: [3, 7.5], y: [3.5, 7.5] }, "A resized brush")
  await drag("bubble", [3, 3.5], [2, 2.5])
  near((await read("bubble")).brushed, { x: [2, 7.5], y: [2.5, 7.5] }, "A brush resized by its corner")
  // An edge dragged past the other stops a pixel short of it, and a brush moved against the plot's side keeps its size.
  await drag("bubble", [2, 5], [9, 5])
  state = await read("bubble")
  near(state.brushed, { x: [7.5 - 7 / 236, 7.5], y: [2.5, 7.5] }, "An edge dragged past the other")
  await set("bubble", { x: [2, 4], y: [2, 4] })
  await drag("bubble", [3, 3], [20, 20])
  near((await read("bubble")).brushed, { x: [6, 8], y: [7, 9] }, "A brush moved against the corner of the plot")
  // A new drag outside the brush draws another in its place.
  await drag("bubble", [1.5, 1.5], [3, 2.5])
  state = await read("bubble")
  near(state.brushed, { x: [1.5, 3], y: [1.5, 2.5] }, "A second brush")
  dragged(state.events, "A drag that draws a brush")
  near(state.events.at(-1)[0], { x: [1.5, 3], y: [1.5, 2.5] }, "What a drag came to")
  await drawnAt("bubble", state, "A second brush")

  // A press that does not travel is a click and not a brush. A double-click clears the brush.
  await hover("bubble", 7, 8)
  await page.mouse.down()
  await page.mouse.up()
  state = await read("bubble")
  assert.deepEqual(state.events, [])
  await page.mouse.dblclick(...await spot("bubble", 7, 8))
  state = await read("bubble")
  assert.deepEqual([state.brushed, state.flag, state.events], [null, "false", [[null, false]]])
  await page.mouse.dblclick(...await spot("bubble", 7, 8))
  assert.deepEqual((await read("bubble")).events, [])

  // A gesture the browser takes away leaves the brush where it began.
  await set("bubble", { x: [2, 4], y: [2, 4] })
  await drag("bubble", [3, 3], [5, 5], { hold: true })
  state = await read("bubble")
  near(state.brushed, { x: [4, 6], y: [4, 6] }, "A brush being moved")
  assert.equal(state.brushing, true)
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 })))
  await page.mouse.up()
  state = await read("bubble")
  near(state.brushed, { x: [2, 4], y: [2, 4] }, "A cancelled gesture")
  assert.deepEqual([state.brushing, state.events.length, state.events[0][1]], [false, 1, false])

  // The application sets the brush in the same units. An extent is brought inside the axes, and one that misses them is refused.
  const applied = await page.evaluate(() => {
    const chart = window.charts.bubble, results = {}
    chart.brush({ x: [0, 3], y: [8, 20] })
    results.clipped = chart.state().brushed
    chart.brush({ x: [3, 3], y: [2, 6] })
    results.widened = chart.state().brushed
    chart.brush({ x: [-5, 50], y: [0, 90] })
    results.whole = chart.state().brushed
    chart.brush({ x: [2, 5], y: [2, 6] })
    results.heard = window.events.bubble.splice(0)
    results.frozen = Object.isFrozen(chart.state().brushed) && Object.isFrozen(chart.state().brushed.x)
    results.refused = [() => chart.brush({ x: [20, 30], y: [2, 6] }), () => chart.brush({ x: [2, 5] }), () => chart.brush({ x: [5, 2], y: [2, 6] }),
      () => chart.brush({ x: [2, 5], y: [2, 6], z: [1, 2] }), () => chart.brush([2, 5]), () => chart.brush({ x: [2, 5], y: [2] })].map(window.refused)
    results.kept = chart.state().brushed
    results.after = window.events.bubble.length
    return results
  })
  near(applied.clipped, { x: [1, 3], y: [8, 9] }, "An extent past the axes")
  near(applied.widened, { x: [3, 3 + 7 / 236], y: [2, 6] }, "An extent with no width")
  assert.deepEqual([applied.whole, applied.kept, applied.after, applied.frozen, applied.heard.map(event => event[1])],
    [null, { x: [2, 5], y: [2, 6] }, 0, true, [false, false, false, false]])
  assert.deepEqual(applied.refused, ["RangeError: Expected an extent that reaches the chart's x axis", "TypeError: Expected x and y together",
    "RangeError: Expected extent.x as two numbers, the smaller first", "TypeError: This chart has no brush on z", "TypeError: Expected what to brush as an object, or null",
    "RangeError: Expected extent.y as two numbers, the smaller first"])

  // Each end is a slider. Tab reaches them after the plot, and arrow keys move the one in focus.
  await set("bubble", null)
  await page.evaluate(() => document.querySelector("#bubble [role=group]").focus())
  await page.keyboard.press("Tab")
  state = await read("bubble")
  assert.deepEqual([state.focus, state.sliders[0][6], state.sliders[1][6]], ["x-start", "1", "0"])
  await page.keyboard.press("ArrowRight")
  state = await read("bubble")
  near(state.brushed, { x: [1.35, 8], y: [1, 9] }, "An end moved by a key")
  assert.deepEqual(state.events.map(event => event[1]), [false])
  assert.deepEqual(state.sliders[0].slice(0, 5), ["Brush x start", 1, 8 - 7 / 236, 1.35, "1.35"])
  await page.keyboard.press("Tab")
  await page.keyboard.press("Shift+ArrowLeft")
  await page.keyboard.press("Tab")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("Tab")
  await page.keyboard.press("PageDown")
  state = await read("bubble")
  near(state.brushed, { x: [1.35, 6.6], y: [1.4, 7.4] }, "Four ends moved by keys")
  assert.equal(state.focus, "y-end")
  await drawnAt("bubble", state, "A brush set by keys")
  await page.keyboard.press("Home")
  near((await read("bubble")).brushed, { x: [1.35, 6.6], y: [1.4, 1.4 + 8 / 156] }, "Home on an end")
  await page.keyboard.press("End")
  near((await read("bubble")).brushed, { x: [1.35, 6.6], y: [1.4, 9] }, "End on an end")
  await page.evaluate(() => window.presses())
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  state = await read("bubble")
  assert.deepEqual([state.brushed, state.events.at(-1), await page.evaluate(() => window.presses())],
    [null, [null, false], [["Escape", true, false], ["Escape", false, true]]])

  // New data moves the axes under the brush. What is brushed stays what it was, in their units.
  await hover("bubble", 7.6, 1.4)
  await set("bubble", { x: [2, 5], y: [2, 6] })
  const before = (await read("bubble")).box
  await page.evaluate(data => window.charts.bubble.reset(data), bubbles(2))
  state = await read("bubble")
  assert.deepEqual([state.brushed, state.events], [{ x: [2, 5], y: [2, 6] }, []])
  assert.notDeepEqual(state.box, before)
  await drawnAt("bubble", state, "A brush after new data")
  // Readings that have left the brush behind do not move it, and its sliders stay inside the axes.
  await page.evaluate(data => window.charts.bubble.reset(data), bubbles(1, 100))
  state = await read("bubble")
  assert.deepEqual([state.brushed, state.shown, state.sliders[0].slice(1, 4), state.sliders[1].slice(1, 4)],
    [{ x: [2, 5], y: [2, 6] }, true, [101, 101, 101], [101 + 7 / 236, 108, 101 + 7 / 236]])
  // One reading has no span to brush along, and the brush waits for one.
  await page.evaluate(data => window.charts.bubble.reset({ rows: data.rows.slice(0, 1) }), bubbles())
  state = await read("bubble")
  assert.deepEqual([state.brushed, state.shown, state.cursor], [{ x: [2, 5], y: [2, 6] }, false, ""])
  await page.evaluate(data => window.charts.bubble.reset(data), bubbles())
  state = await read("bubble")
  assert.deepEqual([state.brushed, state.shown, state.cursor], [{ x: [2, 5], y: [2, 6] }, true, "crosshair"])
  await drawnAt("bubble", state, "A brush after the readings came back")

  // The brush is drawn in the ink the chart marks its selection with, and follows a new theme without letting go of what is brushed.
  const light = state.edge
  assert.ok(Array.isArray(await page.evaluate(() => window.charts.bubble.update({ theme: "semiotic-dark" }))), "A new theme resolves with its diagnostics")
  state = await read("bubble")
  assert.notEqual(state.edge, light)
  assert.deepEqual([state.brushed, state.events], [{ x: [2, 5], y: [2, 6] }, []])
  await drawnAt("bubble", state, "A brush under another theme")

  // Disposing the chart takes its brush with it and leaves the page as it was.
  assert.deepEqual(await page.evaluate(() => {
    const chart = window.charts.bubble, target = window.targetOf("bubble")
    chart.dispose()
    return { gone: document.querySelector("#bubble [data-chart-brush]") === null, styles: [target.style.cursor, target.style.touchAction, target.style.userSelect],
      after: window.refused(() => chart.brush(null)) }
  }), { gone: true, styles: ["", "", ""], after: "Error: Chart is disposed" })
  await page.evaluate(() => document.getElementById("bubble").remove())

  // A request can say what is brushed at first. A brush along one axis is named by it, and is one slider and its two ends.
  const along = await page.evaluate(async data => {
    const chart = await window.mount("days", "mountBubble", { data, axes: { x: { label: "Days", brush: { extent: [2, 5] } } } })
    return { first: chart.state().brushed, heard: window.events.days.splice(0), name: window.groupOf("days").getAttribute("aria-label"),
      labels: Array.from(document.querySelectorAll("#days [role=slider]"), node => node.getAttribute("aria-label")),
      help: document.getElementById(window.groupOf("days").getAttribute("aria-describedby")).textContent }
  }, bubbles())
  assert.deepEqual(along, { first: { x: [2, 5] }, heard: [[{ x: [2, 5] }, false]], name: "Days brush", labels: ["Days brush start", "Days brush, both ends", "Days brush end"],
    help: "Arrow keys move an end or the whole brush. Shift with an arrow, Page Up and Page Down move further. Home and End go to the limits. " +
      "Plus and minus narrow and widen the brush. Escape clears the brush." })
  // Along one axis the brush covers the plot across the other, and a drag anywhere in it moves it.
  assert.equal((await read("days")).touch, "pan-y")
  await drag("days", [3, 0.15], [4, 0.85])
  state = await read("days")
  // The chart began brushed, so where its axis stands is read from a brush three units wide: to a thousandth of a unit.
  near(state.brushed, { x: [3, 6] }, "A brush along x", 1e-3)
  await drawnAt("days", state, "A brush along x")
  await page.evaluate(() => { window.charts.days.dispose(); document.getElementById("days").remove() })

  // A chart drawn smaller than its plot is brushed in the same units.
  await page.evaluate(data => window.mount("small", "mountBubble", { data, axes: { x: { draw: false, brush: true }, y: { draw: false, brush: true } }, legend: false }, undefined, 130), bubbles())
  await drag("small", [2, 3], [6, 7])
  state = await read("small")
  near(state.brushed, { x: [2, 6], y: [3, 7] }, "A brush on a chart drawn at half size")
  await drawnAt("small", state, "A brush on a chart drawn at half size")
  assert.ok(state.box.right - state.box.left < 70, "The chart is drawn at half size")
  await page.evaluate(() => { window.charts.small.dispose(); document.getElementById("small").remove() })

  // Bars are brushed along their value axis, whichever way they run. The brush is one slider and its two ends.
  await page.evaluate(async data => {
    await window.mount("bars", "mountGroupedBar", { data, axes: { y: { brush: true } } })
    await window.mount("across", "mountGroupedBar", { data: { ...data, orientation: "horizontal" }, axes: { x: { brush: { step: 5, snap: true, minSpan: 10 } } } })
  }, bars)
  state = await read("bars")
  assert.deepEqual([state.touch, state.sliders.map(slider => [slider[0], slider[4], slider[5]])],
    ["pan-x", [["Brush start", "0", "vertical"], ["Brush, both ends", "Everything, 0 to 30", "vertical"], ["Brush end", "30", "vertical"]]])
  await drag("bars", [0.3, 6], [0.8, 21])
  state = await read("bars")
  near(state.brushed, { y: [6, 21] }, "A brush along the values of bars")
  await drawnAt("bars", state, "A brush along the values of bars")
  // The whole brush moves, narrows and widens from the keyboard.
  await page.evaluate(() => document.querySelector("#bars [role=group]").focus())
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  assert.equal((await read("bars")).focus, "range")
  await page.keyboard.press("ArrowUp")
  near((await read("bars")).brushed, { y: [7.5, 22.5] }, "A brush moved by a key")
  await page.keyboard.press("+")
  near((await read("bars")).brushed, { y: [9, 21] }, "A brush narrowed by a key")
  await page.keyboard.press("-")
  await page.keyboard.press("-")
  near((await read("bars")).brushed, { y: [6, 24] }, "A brush widened by a key")
  await page.keyboard.press("End")
  state = await read("bars")
  near(state.brushed, { y: [12, 30] }, "A brush sent to the end")
  assert.deepEqual(state.sliders[1].slice(1, 5), [0, 12, 12, "12 to 30"])
  // Ends kept on a step stay on it under a pointer and under keys, and the brush is never narrower than asked.
  state = await read("across")
  assert.deepEqual([state.touch, state.sliders.map(slider => slider[5])], ["pan-y", ["horizontal", "horizontal", "horizontal"]])
  await drag("across", [6, 0.3], [21, 0.8])
  near((await read("across")).brushed, { x: [5, 20] }, "A brush kept on a step")
  await drag("across", [5, 0.5], [18.4, 0.5])
  near((await read("across")).brushed, { x: [10, 20] }, "A brush no narrower than asked")
  await page.evaluate(() => document.querySelector("#across [role=group]").focus())
  await page.keyboard.press("Tab")
  await page.keyboard.press("ArrowLeft")
  near((await read("across")).brushed, { x: [5, 20] }, "An end moved by one step")

  // A line of readings along a numeric x is brushed along it. One along names has no x to brush, and is still brushed along its values.
  const named = await page.evaluate(async () => {
    await window.mount("area", "mountArea", { data: { series: ["Visits"], rows: [1, 2, 3, 4, 5, 6].map(x => ({ id: "d" + x, x, values: [x * x] })) }, axes: { x: { brush: true } } })
    const data = { series: ["Visits"], rows: ["Mon", "Tue", "Wed"].map((id, i) => ({ id, values: [i + 2] })) }, plot = { width: 260, height: 180 }
    return [await window.declined("mountArea", { title: "named", plot, data, axes: { x: { brush: true } } }),
      await window.declined("mountArea", { title: "named", plot, data, axes: { y: { brush: true } } })]
  })
  assert.deepEqual(named, ["TypeError: This chart has no numeric x axis to brush", "accepted"])
  await drag("area", [2, 0.2], [4.5, 0.7])
  state = await read("area")
  near(state.brushed, { x: [2, 4.5] }, "A brush along the x of an area")
  await drawnAt("area", state, "A brush along the x of an area")

  // A plot an author draws is brushed the same way.
  await page.evaluate(([rows, axes]) => window.mount("plot", "mountPlot", { data: rows.map(row => ({ id: row.id, x: row.x, y: row.y })), x: "x", y: "y", id: "id", axes }),
    [bubbles().rows, both])
  await drag("plot", [2, 3], [6, 7])
  state = await read("plot")
  near(state.brushed, { x: [2, 6], y: [3, 7] }, "A brush on a plot")
  await drawnAt("plot", state, "A brush on a plot")

  // A histogram is brushed along its bins, and the brush takes every bin it touches.
  await page.evaluate(async ([rows, axes]) => {
    const plot = { width: 300, height: 160 }, cells = { xField: "v", yField: "w", x: { start: 0, step: 2, bins: 5 }, y: { start: 0, step: 5, bins: 2 }, aggregation: "count", plot }
    await window.mount("bins", "mountHistogram", { xField: "v", x: { bins: 5 }, plot, axes: { x: { brush: true } } })
    window.charts.bins.push(rows)
    await window.mount("cells", "mountHeatmap", { ...cells, axes })
    window.charts.cells.push(rows)
    // A brush told not to keep to the bins reads between them.
    await window.mount("loose", "mountHeatmap", { ...cells, axes: { x: { brush: { snap: false } } } })
    window.charts.loose.push(rows)
    await new Promise(done => setTimeout(done, 400))
  }, [visits, both])
  state = await read("bins")
  assert.deepEqual([state.brushed, state.touch, state.sliders.map(slider => slider.slice(0, 5))],
    [null, "pan-y", [["Brush start", 0, 8, 0, "0"], ["Brush, both ends", 0, 0, 0, "Everything, 0 to 10"], ["Brush end", 2, 10, 10, "10"]]])
  // The chart hears its pointer on its axes too. A drag that begins under the plot draws nothing.
  await drag("bins", [2.5, 1.12], [5.5, 1.08])
  state = await read("bins")
  assert.deepEqual([state.brushed, state.events, state.cursor], [null, [], ""])
  await drag("bins", [2.5, 0.3], [5.5, 0.6])
  state = await read("bins")
  assert.deepEqual([state.brushed, state.state.selected], [{ x: [2, 6] }, null])
  assert.deepEqual(state.events, [[{ x: [2, 4] }, true], [{ x: [2, 6] }, true], [{ x: [2, 6] }, false]])
  await drawnAt("bins", state, "A brush on a histogram")
  // A drag inside the brush moves it by whole bins or not at all. With no brush, a drag inside one bin is that bin.
  await drag("bins", [3.2, 0.5], [3.8, 0.5])
  assert.deepEqual((await read("bins")).brushed, { x: [2, 6] })
  await drag("bins", [3.2, 0.5], [5.4, 0.5])
  assert.deepEqual((await read("bins")).brushed, { x: [4, 8] })
  await set("bins", null)
  await drag("bins", [3.2, 0.5], [3.8, 0.5])
  assert.deepEqual((await read("bins")).brushed, { x: [2, 4] })
  // An arrow key moves an end by a bin, and never closes the brush.
  await page.evaluate(() => document.querySelector("#bins [role=group]").focus())
  await page.keyboard.press("Tab")
  await page.keyboard.press("ArrowLeft")
  assert.deepEqual((await read("bins")).brushed, { x: [0, 4] })
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  state = await read("bins")
  assert.deepEqual([state.brushed, state.events], [{ x: [2, 4] }, [[{ x: [2, 4] }, false]]])
  // A bar under the brush is still read, and a click still selects it.
  await hover("bins", 3, 0.9)
  await page.mouse.down()
  await page.mouse.up()
  state = await read("bins")
  assert.ok(state.state.selected?.id.includes("[2, 4)"), "A bin under the brush is selected: " + JSON.stringify(state.state.selected))
  assert.deepEqual([state.brushed, state.events], [{ x: [2, 4] }, []])
  // New readings that move the bins leave the extent in the units of the axis.
  await page.evaluate(() => window.charts.bins.push([{ id: "late", v: 19, w: 1 }]))
  await page.waitForFunction(() => +window.groupOf("bins").querySelector("[data-brush-part=x-end]").getAttribute("aria-valuemax") > 10)
  state = await read("bins")
  assert.deepEqual(state.brushed, { x: [2, 4] })
  await drawnAt("bins", state, "A brush after the bins moved")
  // Cells are brushed along both of their axes.
  await drag("cells", [2.5, 7], [5.5, 5.5])
  state = await read("cells")
  assert.deepEqual(state.brushed, { x: [2, 6], y: [5, 10] })
  await drawnAt("cells", state, "A brush on a heatmap")
  await drag("loose", [2.5, 0.5], [5.5, 0.5])
  near((await read("loose")).brushed, { x: [2.5, 5.5] }, "A brush between bins", 1e-3)

  // A chart with no numeric axis has nothing to brush along, a chart nobody points at has no brush, and each setting is checked before anything is drawn.
  const refusals = await page.evaluate(async bars => {
    const plot = { width: 260, height: 180 }, pie = { title: "pie", plot, data: { rows: [{ id: "a", value: 3 }, { id: "b", value: 5 }] } }
    const few = { series: ["Day"], rows: [{ id: "North", values: [4] }, { id: "South", values: [9] }] }
    const bar = (y, more) => window.declined("mountGroupedBar", { title: "refused", plot, data: bars, axes: { y }, ...more })
    const before = document.querySelectorAll("[data-chart-brush]").length
    const results = [await window.declined("mountPie", { ...pie, axes: { x: { brush: true } } }), await window.declined("mountPie", { ...pie, axes: { y: { brush: true } } }),
      await window.declined("mountGroupedBar", { title: "inline", data: few, inline: true, axes: { y: { brush: true } } }),
      await window.declined("mountGroupedBar", { title: "sparkline", data: few, mode: "sparkline", axes: { y: { brush: true } } }),
      await window.declined("mountGroupedBar", { title: "refused", plot, data: bars, axes: { x: { brush: true } } }),
      await window.declined("mountGroupedBar", { title: "refused", plot, data: bars, axes: { z: { brush: true } } }),
      await bar({ brush: null }), await bar({ brush: "y" }), await bar({ brush: { direction: "y" } }), await bar({ brush: { label: "Visits" } }),
      await bar({ brush: { accent: "red" } }), await bar({ brush: { format: "days" } }), await bar({ brush: { onChange() {} } }), await bar({ brush: { axis: "Day" } }),
      await bar({ brush: { minSpan: -1 } }), await bar({ brush: { minSpan: { x: 1 } } }), await bar({ brush: { step: 0 } }), await bar({ brush: { largeStep: -2 } }),
      await bar({ brush: { snap: true } }), await bar({ brush: { snap: "bins" } }), await bar({ brush: { extent: [50, 60] } }), await bar({ brush: { extent: [1] } }),
      await bar({ brush: { extent: "all" } }), await bar({ brush: { extent: [9, 2] } }),
      // The spellings a brush and its axis had before are not read as anything.
      await bar({ brush: true }, { labels: { yLabel: "Visits" } }), await bar({ brush: true }, { yExtent: [0, 40] }), await bar({ brush: true }, { legendInteraction: "filter" }),
      await bar({ brush: true }, { chartBrush: { dimension: "y" } }), await bar({ brush: true }, { brush: true })]
    // A chart whose request asked for no brush has none to set.
    const plain = await window.feeds.mountGroupedBar(window.stand("plain"), { title: "plain", plot, data: bars })
    const unbrushed = [window.refused(() => plain.brush({ y: [1, 2] })), window.refused(() => plain.brush(null)), plain.state().brushed, plain.state().brushing]
    plain.dispose()
    document.getElementById("plain").remove()
    // A brush words its values as the mount's format words the axis, and whoever subscribed hears what brush() set.
    const worded = await window.feeds.mountGroupedBar(window.stand("worded"), { title: "worded", plot, data: bars, axes: { y: { label: "Visits", brush: true } } },
      { format: { y: value => value + " visits" } })
    const seen = [], stop = worded.subscribe(state => seen.push(state.brushed))
    worded.brush({ y: [6, 21] })
    stop()
    worded.brush({ y: [9, 21] })
    const texts = Array.from(document.querySelectorAll("#worded [role=slider]"), node => node.getAttribute("aria-label") + ": " + node.getAttribute("aria-valuetext"))
    // The axes of a chart-feeds chart are part of its request. `update` changes its look and leaves its brush alone.
    let fixed
    try { await worded.update({ axes: { y: { brush: false } } }) } catch (error) { fixed = error.constructor.name + ": " + error.message }
    const kept = worded.state().brushed
    worded.dispose()
    document.getElementById("worded").remove()
    return { results, unbrushed, worded: { seen, texts, fixed, kept }, left: document.querySelectorAll("[data-chart-brush]").length - before }
  }, bars)
  const how = "TypeError: Expected axes.y.brush to be a boolean or { step, largeStep, snap, minSpan, extent }", pair = "RangeError: Expected axes.y.brush.extent as two numbers, the smaller first"
  assert.deepEqual(refusals, { results: ["TypeError: This chart has no numeric x axis to brush", "TypeError: This chart has no numeric y axis to brush",
    "Error: A chart that answers no pointer has no brush", "Error: A chart that answers no pointer has no brush", "TypeError: This chart has no numeric x axis to brush",
    "TypeError: Unknown axes option z", how, how, "TypeError: Unknown axes.y.brush option direction", "TypeError: Unknown axes.y.brush option label",
    "TypeError: Unknown axes.y.brush option accent", "TypeError: Unknown axes.y.brush option format", "TypeError: Unknown axes.y.brush option onChange",
    "TypeError: Unknown axes.y.brush option axis", "RangeError: Expected axes.y.brush.minSpan of zero or more", "RangeError: Expected axes.y.brush.minSpan of zero or more",
    "RangeError: Expected axes.y.brush.step above zero", "RangeError: Expected axes.y.brush.largeStep above zero", "TypeError: Expected snap as true with a step, or false",
    "TypeError: Expected axes.y.brush.snap to be a boolean", "RangeError: Expected an extent that reaches the chart's y axis", pair, pair, pair,
    "TypeError: Unknown grouped-bar option labels", "TypeError: Unknown grouped-bar option yExtent", "TypeError: Unknown grouped-bar option legendInteraction",
    "TypeError: Unknown grouped-bar option chartBrush", "TypeError: Unknown grouped-bar option brush"],
  unbrushed: ["TypeError: This chart has no brush on y", "accepted", null, false],
  worded: { seen: [{ y: [6, 21] }], texts: ["Visits brush start: 9 visits", "Visits brush, both ends: 9 visits to 21 visits", "Visits brush end: 21 visits"],
    fixed: "TypeError: This chart cannot change axes in place", kept: { y: [9, 21] } }, left: 0 })

  // A line chart is not ready when it is mounted, and has nothing to brush until it is. Its brush is named by its axis and worded by the mount's format.
  const days = Array.from({ length: 12 }, (_, i) => ({ id: "d" + i, x: i * 10, y: 20 + ((i * 7) % 11) * 5 }))
  const lined = await page.evaluate(async days => {
    const chart = window.charts.line = window.hosts.mountLine(window.stand("line", 520), { data: days, title: "Visits", axes: { x: { label: "Days", brush: true } }, animation: false },
      { format: { x: day => "day " + Math.round(day) }, onChange: window.hears("line") })
    const early = window.refused(() => chart.brush({ x: [10, 20] }))
    await chart.ready
    const group = window.groupOf("line"), frame = group.closest("[data-brush-frame]"), target = window.targetOf("line")
    return { early, dims: group.dataset.chartBrush, name: group.getAttribute("aria-label"), brushes: document.querySelectorAll("#line [data-chart-brush]").length,
      framed: Boolean(frame) && frame.parentElement === target, tip: frame && getComputedStyle(frame).pointerEvents, members: ["brushSurface" in chart, typeof chart.brush] }
  }, days)
  assert.deepEqual(lined, { early: "Error: Wait for the chart to be ready before brushing it", dims: "x", name: "Days brush", brushes: 1, framed: true, tip: "none",
    members: [false, "function"] })
  state = await read("line")
  assert.deepEqual([state.brushed, state.touch, state.sliders.map(slider => [slider[0], slider[4]])],
    [null, "pan-y", [["Days brush start", "day 0"], ["Days brush, both ends", "Everything, day 0 to day 110"], ["Days brush end", "day 110"]]])
  // The x axis runs from 0 to 110.
  assert.deepEqual([state.sliders[0][1], state.sliders[2][2]], [0, 110])
  // The axes the brush reads are the ones the marks are drawn on: a pointer where they put a reading finds its mark.
  await hoverMark("line", 40, "d4")
  state = await read("line")
  assert.deepEqual([state.cursor, state.brushed], ["crosshair", null])
  assert.ok(state.tip?.includes("50"), "A hovered point is read: " + state.tip)
  // The chart hears its pointer on its axes and title too. A drag there draws nothing.
  await hover("line", -8, 0.5)
  assert.equal((await read("line")).cursor, "")
  await drag("line", [-8, 0.5], [-2, 0.7])
  state = await read("line")
  assert.deepEqual([state.brushed, state.events, state.cursor], [null, [], ""])
  await drag("line", [25, 0.2], [65, 0.8])
  state = await read("line")
  near(state.brushed, { x: [25, 65] }, "A brush drawn on a line", 1e-2)
  dragged(state.events, "A drag on a line")
  assert.deepEqual([state.state.selected, state.sliders[0][4]], [null, "day 25"])
  await drawnAt("line", state, "A brush drawn on a line")
  // Inside the brush a point is still read and still selected.
  await hoverMark("line", 50, "d5")
  state = await read("line")
  assert.equal(state.cursor, "move")
  await page.mouse.down()
  await page.mouse.up()
  state = await read("line")
  assert.deepEqual([state.state.selected?.id, state.events], ["d5", []])
  await page.mouse.down()
  await page.mouse.up()
  // A double-click on the title clears nothing. One on the plot does, and the brush is drawn again.
  const title = await page.evaluate(() => { const { left, top } = document.querySelector("#line").getBoundingClientRect(); return [left + 60, top + 10] })
  await page.mouse.dblclick(...title)
  near((await read("line")).brushed, { x: [25, 65] }, "A double-click around the plot", 1e-2)
  // A key on an end of the brush moves the brush, and no mark of the chart it lies on.
  await page.mouse.move(2, 2)
  await page.evaluate(() => { window.presses(); document.querySelector('#line [data-brush-part="x-start"]').focus() })
  await page.keyboard.press("ArrowRight")
  state = await read("line")
  near(state.brushed, { x: [30.5, 65] }, "An end moved by a key on a line", 1e-2)
  assert.deepEqual([state.state.focused, state.state.selected, state.tip, await page.evaluate(() => window.presses())], [null, null, null, [["ArrowRight", true, false]]])
  // The line grows as it is fed. What is brushed stays, and is drawn where the longer axis puts it.
  await page.evaluate(() => window.charts.line.push([{ id: "d12", x: 120, y: 30 }, { id: "d13", x: 220, y: 40 }]))
  state = await read("line")
  near(state.brushed, { x: [30.5, 65] }, "A brush after a push", 1e-2)
  assert.deepEqual([state.sliders[0][1], state.sliders[2][2], state.events], [0, 220, []])
  await drawnAt("line", state, "A brush after a push")
  await hoverMark("line", 120, "d12")
  // A new theme leaves the brush where it is.
  assert.ok(Array.isArray(await page.evaluate(() => window.charts.line.update({ theme: "semiotic-dark" }))), "A new theme on a line resolves with its diagnostics")
  state = await read("line")
  near(state.brushed, { x: [30.5, 65] }, "A brush under another theme on a line", 1e-2)
  await drawnAt("line", state, "A brush under another theme on a line")
  // A narrower page scales the chart, and the brush with it.
  await page.evaluate(async () => {
    document.querySelector("#line").style.width = "300px"
    for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve))
  })
  state = await read("line")
  near(state.brushed, { x: [30.5, 65] }, "A brush on a narrower line", 1e-2)
  await drawnAt("line", state, "A brush on a narrower line")
  await hoverMark("line", 40, "d4")
  await drag("line", [100, 0.2], [200, 0.8])
  // A unit of this axis is about a pixel of the narrower page. The ends are right to a twentieth of one.
  near((await read("line")).brushed, { x: [100, 200] }, "A brush drawn on a narrower line", 5e-2)

  // A line with nothing on it yet takes a brush, which shows once there is an axis to run along.
  const fed = await page.evaluate(async () => {
    const chart = await window.host("feed", "mountLine", { title: "Feed", axes: { x: { brush: true } }, animation: false })
    const before = window.read("feed").shown
    await chart.push([{ id: "a", x: 1, y: 2 }, { id: "b", x: 5, y: 3 }, { id: "c", x: 9, y: 1 }])
    const read = window.read("feed")
    return [before, read.shown, read.sliders[0][1], read.sliders[2][2]]
  })
  assert.deepEqual(fed, [false, true, 1, 9])
  await drag("feed", [2, 0.3], [6, 0.6])
  near((await read("feed")).brushed, { x: [2, 6] }, "A brush on a line that was fed", 1e-2)
  // The axes are changed in place: the brush goes where the request now puts it, and what was brushed along the other axis is let go.
  const turned = await page.evaluate(async () => {
    const chart = window.charts.feed
    await chart.update({ axes: { x: { label: "Step" }, y: { label: "Depth", brush: true } } })
    const groups = Array.from(document.querySelectorAll("#feed [data-chart-brush]"), group => [group.dataset.chartBrush, group.getAttribute("aria-label")])
    return [chart.state().brushed, groups, window.refused(() => chart.brush({ x: [2, 6] })), window.refused(() => chart.brush({ y: [1.5, 2.5] })), chart.state().brushed]
  })
  assert.deepEqual(turned, [null, [["y", "Depth brush"]], "TypeError: This chart has no brush on x", "accepted", { y: [1.5, 2.5] }])
  // Axes that ask for no brush take it off the chart, with what it held and the styles it put on the plot.
  assert.deepEqual(await page.evaluate(async () => {
    const chart = window.charts.feed, target = window.targetOf("feed")
    await chart.update({ axes: { x: { label: "Step" }, y: { label: "Depth" } } })
    return [chart.state().brushed, document.querySelectorAll("#feed [data-chart-brush]").length, [target.style.cursor, target.style.touchAction, target.style.userSelect],
      window.refused(() => chart.brush({ y: [1.5, 2.5] })), window.events.feed.at(-1)]
  }), [null, 0, ["", "", ""], "TypeError: This chart has no brush on y", [null, false]])

  // Drawn as SVG the same line takes the same brush, and its marks are still read and chosen under it.
  await page.evaluate(([days, axes]) => window.host("drawn", "mountLine", { data: days, title: "Visits as SVG", axes, animation: false }, { renderer: "svg" }), [days, both])
  await drag("drawn", [25, 25], [65, 60])
  state = await read("drawn")
  near(state.brushed, { x: [25, 65], y: [25, 60] }, "A brush on a line drawn as SVG", 1e-2)
  await drawnAt("drawn", state, "A brush on a line drawn as SVG")
  await hover("drawn", 50, 30)
  state = await read("drawn")
  assert.deepEqual([state.state.hovered?.id, state.cursor, state.touch], ["d5", "move", "none"])
  await page.mouse.down()
  await page.mouse.up()
  assert.deepEqual([(await read("drawn")).state.selected?.id, (await read("drawn")).events], ["d5", []])

  // Bars have one numeric axis, whichever way they lie. A path through two measures has two.
  const stood = await page.evaluate(async ([days, axes]) => {
    const plot = { width: 420, height: 200 }
    const rows = [["North", 4], ["South", 12], ["East", 7]].map(([category, value]) => ({ id: category, category, value }))
    const bar = (name, orientation, axes) => ({ version: 4, chart: "bar", orientation, plot, title: name, axes, rows })
    await window.host("upright", "mountChart", bar("upright", "vertical", { y: { label: "Units", brush: true } }))
    await window.host("sideways", "mountChart", bar("sideways", "horizontal", { x: { brush: true } }))
    await window.host("path", "mountConnectedScatterplot", { data: days.map(({ id, x, y }) => ({ id, x: y, y: x })), axes, animation: false })
    const dims = {}
    for (const name of ["upright", "sideways", "path"]) dims[name] = [window.groupOf(name).dataset.chartBrush, window.groupOf(name).getAttribute("aria-label")]
    return { dims, refused: [await window.declined("mountChart", bar("refused", "vertical", { x: { brush: true } }), window.hosts),
      await window.declined("mountChart", bar("refused", "horizontal", { y: { brush: true } }), window.hosts),
      await window.declined("mountChart", { ...bar("refused", "vertical", { y: { brush: true } }), version: 3 }, window.hosts),
      await window.declined("mountChart", { ...bar("refused", "vertical", { y: { brush: true } }), labels: { title: "Bars" } }, window.hosts)] }
  }, [days, both])
  assert.deepEqual(stood.dims, { upright: ["y", "Units brush"], sideways: ["x", "Brush"], path: ["xy", "Brush"] })
  // The request is version 4. An earlier version is refused, and so are the labels it kept apart from its axes.
  assert.deepEqual(stood.refused, ["TypeError: This chart has no numeric x axis to brush", "TypeError: This chart has no numeric y axis to brush",
    "HostError: unsupportedVersion", "HostError: invalidInput"])
  await drag("upright", [0.5, 3], [0.5, 9])
  state = await read("upright")
  near(state.brushed, { y: [3, 9] }, "A brush on bars", 1e-2)
  await drawnAt("upright", state, "A brush on bars")
  await hover("upright", 0.5, 6)
  assert.equal((await read("upright")).state.hovered?.id, "South")
  await drag("sideways", [3, 0.5], [9, 0.5])
  state = await read("sideways")
  near(state.brushed, { x: [3, 9] }, "A brush on bars that lie across", 1e-2)
  await drawnAt("sideways", state, "A brush on bars that lie across")
  await drag("path", [30, 20], [50, 60])
  state = await read("path")
  near(state.brushed, { x: [30, 50], y: [20, 60] }, "A brush on a path", 1e-2)
  await drawnAt("path", state, "A brush on a path")

  // A scatterplot is drawn by another host. Its points are read and chosen under the brush, and a key on the brush chooses none.
  await page.evaluate(([days, axes]) => window.host("dots", "mountScatterplot", { data: days, title: "Visits as points", axes, animation: false }), [days, both])
  state = await read("dots")
  assert.deepEqual([state.flag, state.brushed, state.touch, await page.evaluate(() => window.groupOf("dots").dataset.chartBrush)], ["false", null, "none", "xy"])
  await hover("dots", 40, 50)
  state = await read("dots")
  assert.equal(state.state.hovered?.id, "d4")
  assert.ok(state.tip?.includes("50"), "A hovered point of a scatterplot is read: " + state.tip)
  await drag("dots", [25, 25], [65, 60])
  state = await read("dots")
  near(state.brushed, { x: [25, 65], y: [25, 60] }, "A brush on a scatterplot", 1e-2)
  dragged(state.events, "A drag on a scatterplot")
  assert.equal(state.state.selected, null)
  await drawnAt("dots", state, "A brush on a scatterplot")
  await hover("dots", 50, 30)
  await page.mouse.down()
  await page.mouse.up()
  state = await read("dots")
  assert.deepEqual([state.state.selected?.id, state.events, state.cursor], ["d5", [], "move"])
  await page.mouse.move(2, 2)
  await page.evaluate(() => document.querySelector('#dots [data-brush-part="y-end"]').focus())
  await page.keyboard.press("ArrowDown")
  state = await read("dots")
  near(state.brushed, { x: [25, 65], y: [25, 57.5] }, "An end moved by a key on a scatterplot", 1e-2)
  assert.equal(state.state.selected?.id, "d5")
  await set("dots", { x: [30, 40], y: [30, 40] })
  near((await read("dots")).brushed, { x: [30, 40], y: [30, 40] }, "A brush the application set on a scatterplot")

  // A chart nobody can point at has no brush, nor one in a line of text. A chart that is gone takes its brush with it.
  const gone = await page.evaluate(async days => {
    const { hosts } = window, x = { brush: true }
    const results = [await window.declined("mountLine", { mode: "sparkline", data: days, axes: { x } }, hosts),
      await window.declined("mountLine", { inline: true, data: days, title: "Visits in a line", axes: { x } }, hosts),
      await window.declined("mountScatterplot", { inline: true, data: days, axes: { x } }, hosts),
      await window.declined("mountConnectedScatterplot", { mode: "sparkline", data: days, axes: { x, y: x } }, hosts)]
    const { line } = window.charts
    line.dispose()
    return [...results, document.querySelector("#line [data-chart-brush]"), document.querySelector("#line [data-brush-frame]"), window.refused(() => line.brush(null))]
  }, days)
  assert.deepEqual(gone, [...Array(4).fill("TypeError: A chart in a line of text has no brush"), null, null, "Error: Chart is disposed"])

  // A waterfall is brushed along its running total, and along its times when its steps are times.
  const fall = await page.evaluate(async () => {
    await window.mount("fall", "mountWaterfall", { data: [{ id: "Open", value: 20 }, { id: "Sales", value: 14 }, { id: "Costs", value: -9 }, { id: "Tax", value: -4 }], axes: { y: { brush: true } } })
    await window.mount("timed", "mountWaterfall", { x: "time", data: [{ id: "a", time: 10, value: 5 }, { id: "b", time: 20, value: -2 }, { id: "c", time: 30, value: 4 }],
      axes: { x: { brush: { extent: [10, 20] } }, y: { brush: { extent: [1, 6] } } } })
    const limits = (name, dim) => [+window.groupOf(name).querySelector("[data-brush-part=" + dim + "-start]").getAttribute("aria-valuemin"),
      +window.groupOf(name).querySelector("[data-brush-part=" + dim + "-end]").getAttribute("aria-valuemax")]
    return [window.groupOf("fall").dataset.chartBrush, limits("fall", "y"), window.groupOf("timed").dataset.chartBrush, limits("timed", "x"), limits("timed", "y"),
      // One of a rectangle's two axes cannot begin brushed without the other.
      await window.declined("mountWaterfall", { title: "refused", x: "time", data: [{ id: "a", time: 10, value: 5 }, { id: "b", time: 20, value: -2 }],
        axes: { x: { brush: { extent: [10, 20] } }, y: { brush: true } } })]
  })
  assert.deepEqual(fall, ["y", [0, 34], "xy", [5, 35], [0, 7], "TypeError: Expected a first extent on both brushed axes, or on neither"])
  await drag("fall", [0.3, 5], [0.7, 25])
  state = await read("fall")
  near(state.brushed, { y: [5, 25] }, "A brush along the running total of a waterfall", 1e-3)
  await drawnAt("fall", state, "A brush along the running total of a waterfall")
  // The bar under the brush is still read: the second step ends at 34.
  await hover("fall", 0.375, 30)
  state = await read("fall")
  assert.equal(state.state.hovered?.id, "Sales")
  assert.ok(state.tip?.includes("14"), "A hovered step is read under the brush: " + state.tip)
  near(state.brushed, { y: [5, 25] }, "A brush a pointer passed over", 1e-3)
  // Bring the chart onto the screen before its brush is measured.
  await spot("timed", 10, 1)
  state = await read("timed")
  near(state.brushed, { x: [10, 20], y: [1, 6] }, "A brush along the times and totals of a waterfall")
  assert.deepEqual(state.events, [[{ x: [10, 20], y: [1, 6] }, false]])
  await drawnAt("timed", state, "A brush along the times and totals of a waterfall")
  // Its settings are changed in place and the brush stays.
  await page.evaluate(() => window.charts.fall.update({ connectors: true }))
  near((await read("fall")).brushed, { y: [5, 25] }, "A brush after the connectors were drawn", 1e-3)

  // A bump chart is brushed along its places, first at the top, and along a numeric x.
  const ranked = { series: ["A", "B", "C"], rows: [{ id: "Q1", x: 1, values: [3, 5, 9] }, { id: "Q2", x: 2, values: [8, 4, 6] }, { id: "Q3", x: 3, values: [2, 7, 5] }] }
  const places = await page.evaluate(async ([data, axes]) => {
    await window.mount("places", "mountBump", { data, axes })
    const group = window.groupOf("places"), top = part => group.querySelector("[data-brush-part=" + part + "]").firstElementChild.getBoundingClientRect().top
    const limits = dim => [+group.querySelector("[data-brush-part=" + dim + "-start]").getAttribute("aria-valuemin"), +group.querySelector("[data-brush-part=" + dim + "-end]").getAttribute("aria-valuemax")]
    return [group.dataset.chartBrush, limits("x"), limits("y"), top("y-start") < top("y-end")]
  }, [ranked, both])
  assert.deepEqual(places, ["xy", [1, 3], [1, 3], true])
  await drag("places", [1.5, 1.25], [2.5, 2.5])
  state = await read("places")
  near(state.brushed, { x: [1.5, 2.5], y: [1.25, 2.5] }, "A brush along the places of a bump chart", 1e-3)
  assert.ok(Math.abs(state.box.top - (await spot("places", 0, 1.25))[1]) <= 0.75 && Math.abs(state.box.bottom - (await spot("places", 0, 2.5))[1]) <= 0.75,
    "First place is at the top of the brush")
  await page.evaluate(() => document.querySelector("#places [data-brush-part=y-start]").focus())
  await page.keyboard.press("Home")
  near((await read("places")).brushed, { x: [1.5, 2.5], y: [1, 2.5] }, "The start of a brush sent to first place", 1e-3)

  // A line chart with an axis for each of two series is brushed along either, each in its own units, or along both.
  const lines = { series: ["Orders", "Revenue"], rows: [{ id: "d1", x: 1, values: [2, 300] }, { id: "d2", x: 2, values: [5, 100] }, { id: "d3", x: 3, values: [9, 500] }] }
  const twoAxes = await page.evaluate(async data => {
    await window.mount("right", "mountMultiAxisLine", { data, axes: { y2: { label: "Revenue", brush: true } } })
    const scales = await window.mount("scales", "mountMultiAxisLine", { data, axes: { y: { brush: true }, y2: { brush: true } } })
    const limits = group => [+group.querySelector("[data-brush-part=y-start]").getAttribute("aria-valuemin"), +group.querySelector("[data-brush-part=y-end]").getAttribute("aria-valuemax")]
    const named = name => Array.from(document.querySelectorAll("#" + name + " [data-chart-brush]"), group => [group.getAttribute("aria-label"), group.dataset.chartBrush, limits(group)])
    scales.brush({ y: [3, 6], y2: [200, 400] })
    const set = scales.state().brushed
    scales.brush({ y2: [150, 250] })
    return { right: named("right"), scales: named("scales"), set, one: scales.state().brushed, refused: [window.refused(() => window.charts.right.brush({ y: [3, 6] })),
      await window.declined("mountGroupedBar", { title: "refused", data: { series: ["Day"], rows: [{ id: "North", values: [4] }] }, axes: { y2: { brush: true } } }),
      await window.declined("mountBubble", { title: "refused", data: { rows: [{ id: "a", x: 1, y: 2, size: 3 }, { id: "b", x: 3, y: 4, size: 3 }] }, axes: { y2: { brush: true } } })] }
  }, lines)
  assert.deepEqual(twoAxes.right, [["Revenue brush", "y", [100, 500]]])
  assert.deepEqual(twoAxes.scales, [["Brush", "y", [2, 9]], ["Right axis brush", "y", [100, 500]]])
  assert.deepEqual([twoAxes.set, twoAxes.one], [{ y: [3, 6], y2: [200, 400] }, { y2: [150, 250] }])
  assert.deepEqual(twoAxes.refused, ["TypeError: This chart has no brush on y", ...Array(2).fill("TypeError: This chart has no right-hand axis to brush")])
  await drag("right", [0.3, 200], [0.7, 400])
  state = await read("right")
  near(state.brushed, { y2: [200, 400] }, "A brush along the right axis of two", 1e-3)
  dragged(state.events, "A drag along the right axis")
  await drawnAt("right", state, "A brush along the right axis of two", 0, { y: state.brushed.y2 })
  // With a brush on each of the two value axes a drag marks one band of the plot, and each axis reports it in its own units.
  assert.deepEqual((await read("scales")).events, [[{ y: [3, 6], y2: [200, 400] }, false], [{ y2: [150, 250] }, false]])
  await set("scales", null)
  await drag("scales", [0.5, 7.25], [0.5, 3.75])
  state = await read("scales")
  near({ y: state.brushed.y }, { y: [3.75, 7.25] }, "The band along the left axis", 1e-3)
  near({ y2: state.brushed.y2 }, { y2: [200, 400] }, "The same band along the right axis", 0.1)
  dragged(state.events, "A drag over two brushes")
  assert.deepEqual([Object.keys(state.brushed), await page.evaluate(() => Array.from(document.querySelectorAll("#scales [data-chart-brush]"), group => group.dataset.brushed))],
    [["y", "y2"], ["true", "true"]])
  await page.mouse.dblclick(...await spot("scales", 0.5, 5))
  state = await read("scales")
  // A double-click clears both. Each brush reports its own clearing: the left axis's, then the right's.
  assert.deepEqual([state.brushed, state.events.map(event => [event[0] && Object.keys(event[0]), event[1]])], [null, [[["y2"], false], [null, false]]])

  // Parallel coordinates have an axis for each measure, and each has a brush of its own under the measure's name.
  const lesson = chartFeedRequest("parallel-coordinates")[0]
  /** Where a value stands on one of the measures, and where a line stands halfway to the next measure. */
  const onAxis = (name, index, value, between = 0) => page.evaluate(([name, index, value, between]) => {
    const host = document.getElementById(name), svg = host.querySelector("svg"), [, , width, height] = svg.getAttribute("viewBox").split(" ").map(Number)
    host.scrollIntoView({ block: "nearest" })
    const rect = svg.getBoundingClientRect(), count = svg.querySelector("[data-record-mark]").querySelectorAll("circle").length
    const x = 54 + (width - 108) * (index + between) / (count - 1), y = 54 + (height - 88) * (1 - value / 10)
    return [rect.left + x / width * rect.width, rect.top + y / height * rect.height]
  }, [name, index, value, between])
  const strips = name => page.evaluate(name => Array.from(document.querySelectorAll("#" + name + " [data-brush-frame]"), frame => {
    const { left, right, top, bottom } = frame.getBoundingClientRect()
    return { left, right, top, bottom, name: frame.querySelector("[data-chart-brush]")?.getAttribute("aria-label") }
  }), name)
  const measured = await page.evaluate(async request => {
    window.charts.measures = await window.feeds.mountParallelCoordinates(window.stand("measures"), { ...request, title: "measures", axes: { y: { brush: true } } }, { onChange: window.hears("measures") })
    const groups = Array.from(document.querySelectorAll("#measures [data-chart-brush]"), group => [group.getAttribute("aria-label"), group.dataset.chartBrush])
    return [groups, document.querySelectorAll("#measures [data-brush-frame]").length, window.charts.measures.state().brushed,
      await window.declined("mountParallelCoordinates", { ...request, axes: { x: { brush: true } } }),
      await window.declined("mountParallelCoordinates", { ...request, axes: { y: { brush: { extent: [1, 2] } } } }),
      await window.declined("mountParallelCoordinates", { ...request, axes: { y: { label: "Measure", brush: true } } })]
  }, lesson)
  assert.deepEqual(measured, [[["Hours brush", "y"], ["Pieces brush", "y"], ["Visits brush", "y"]], 3, null, "TypeError: This chart has no numeric x axis to brush",
    "TypeError: Each measure has its own units. Set a first span with brush()",
    "TypeError: A record view draws its axes from its records. Its request says only which of them to brush"])
  const up = (index, from, to, options) => drag("measures", [index, from], [index, to], { ...options, at: onAxis })
  await up(0, 2, 6)
  state = await read("measures", "Hours brush")
  near(state.brushed, { Hours: [2, 6] }, "A brush along the first measure", 0.05)
  dragged(state.events, "A drag along a measure")
  assert.deepEqual([state.touch, state.sliders.map(slider => slider[5]), state.sliders.map(slider => slider[0])],
    ["pan-x", ["vertical", "vertical", "vertical"], ["Hours brush start", "Hours brush, both ends", "Hours brush end"]])
  let frames = await strips("measures")
  assert.deepEqual(frames.map(frame => frame.name), ["Hours brush", "Pieces brush", "Visits brush"])
  for (const [index, frame] of frames.entries())
    assert.ok(Math.abs((frame.left + frame.right) / 2 - (await onAxis("measures", index, 0))[0]) < 1, "Each brush lies on its own measure: " + frame.name)
  assert.ok(Math.abs(state.box.top - (await onAxis("measures", 0, state.brushed.Hours[1]))[1]) < 1 && Math.abs(state.box.bottom - (await onAxis("measures", 0, state.brushed.Hours[0]))[1]) < 1,
    "The brush is drawn along the measure it is on")
  // A drag on another measure brushes that one too. What was brushed stays.
  await up(2, 3, 8)
  state = await read("measures", "Visits brush")
  near(state.brushed, { Hours: state.brushed.Hours, Visits: [3, 8] }, "A brush on the third measure", 0.05)
  near({ Hours: state.brushed.Hours }, { Hours: [2, 6] }, "The first measure's brush", 0.05)
  assert.ok(state.events.every(event => Object.keys(event[0]).join() === "Hours,Visits"), "Each change reports every brushed measure")
  // A line between two measures is still read and selected: Ada's runs from 3 hours to 7 pieces.
  await page.mouse.move(...await onAxis("measures", 0, 5, 0.5))
  state = await read("measures")
  assert.equal(state.state.hovered?.id, JSON.stringify(["parallel-coordinates", 3, 7, 4]))
  assert.ok(state.tip?.includes("Hours 3"), "A hovered line is read with brushes on the chart: " + state.tip)
  await page.mouse.down()
  await page.mouse.up()
  state = await read("measures")
  assert.equal(state.state.selected?.id, JSON.stringify(["parallel-coordinates", 3, 7, 4]))
  assert.deepEqual([Object.keys(state.brushed), state.events], [["Hours", "Visits"], []])
  // Keys move the brush of the measure in focus, and no other.
  const hoursBefore = state.brushed.Hours
  await page.evaluate(() => window.groupOf("measures", "Visits brush").querySelector("[data-brush-part=range]").focus())
  await page.keyboard.press("End")
  state = await read("measures", "Visits brush")
  near(state.brushed, { Hours: hoursBefore, Visits: [5, 10] }, "A brush sent to the top of its measure", 0.05)
  assert.deepEqual(state.events.map(event => event[1]), [false])
  // The application names the measures it brushes. What it leaves out is cleared, and a measure the chart does not have is refused.
  const namedMeasures = await page.evaluate(() => {
    const chart = window.charts.measures
    chart.brush({ Pieces: [1, 4] })
    const one = chart.state().brushed
    const refused = [window.refused(() => chart.brush({ Depth: [1, 2] })), window.refused(() => chart.brush({ y: [1, 2] }))]
    chart.brush({ Hours: [1, 4], Visits: [6, 9] })
    return [one, refused, chart.state().brushed, Array.from(document.querySelectorAll("#measures [data-chart-brush]"), group => group.dataset.brushed)]
  })
  assert.deepEqual(namedMeasures, [{ Pieces: [1, 4] }, ["TypeError: This chart has no brush on Depth", "TypeError: This chart has no brush on y"],
    { Hours: [1, 4], Visits: [6, 9] }, ["true", "false", "true"]])
  // A narrower page draws the chart smaller, and each brush stays on its measure.
  await page.evaluate(() => { document.getElementById("measures").style.width = "380px" })
  await page.waitForFunction(() => document.querySelector("#measures svg").getBoundingClientRect().width < 400)
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  frames = await strips("measures")
  const hours = (await read("measures", "Hours brush")).box
  assert.ok(Math.abs((frames[0].left + frames[0].right) / 2 - (await onAxis("measures", 0, 0))[0]) < 1 && Math.abs(hours.top - (await onAxis("measures", 0, 4))[1]) < 1.5 &&
    Math.abs(hours.bottom - (await onAxis("measures", 0, 1))[1]) < 1.5, "A brush follows its measure on a narrower page")
  assert.deepEqual([(await read("measures")).touch, await page.evaluate(() => window.targetOf("measures").style.userSelect)], ["pan-x", "none"])

  // Intersections are brushed along their counts, and a process along its times.
  const counted = await page.evaluate(async ([sets, flow]) => {
    const chart = window.charts.sets = await window.feeds.mountIntersections(window.stand("sets"), { ...sets, title: "sets", axes: { x: { brush: true } } }, { onChange: window.hears("sets") })
    const group = window.groupOf("sets"), most = +group.querySelector("[data-brush-part=x-end]").getAttribute("aria-valuemax")
    chart.brush({ x: [most / 4, most / 2] })
    const frame = document.querySelector("#sets [data-brush-frame]").getBoundingClientRect(), box = group.querySelector("[data-brush-part=range]").getBoundingClientRect()
    const process = await window.mount("flow", "mountProcess", { ...flow, axes: { x: { label: "Hour", brush: true } } })
    const steps = window.groupOf("flow"), ends = [+steps.querySelector("[data-brush-part=x-start]").getAttribute("aria-valuemin"), +steps.querySelector("[data-brush-part=x-end]").getAttribute("aria-valuemax")]
    return [group.dataset.chartBrush, group.getAttribute("aria-label"), most > 0, chart.state().brushed.x[1] === most / 2, Math.abs(box.left - (frame.left + frame.width / 4)) < 1,
      Math.abs(box.right - (frame.left + frame.width / 2)) < 1, await window.declined("mountIntersections", { ...sets, axes: { y: { brush: true } } }),
      steps.dataset.chartBrush, steps.getAttribute("aria-label"), ends[0] < ends[1], process.state().brushed]
  }, [chartFeedRequest("intersections")[0], chartFeedRequest("process")[0]])
  assert.deepEqual(counted, ["x", "Count brush", true, true, true, true, "TypeError: This chart has no numeric y axis to brush", "x", "Hour brush", true, null])
  const span = (await read("flow")).sliders
  const [early, late] = [span[0][1] + (span[2][2] - span[0][1]) / 4, span[0][1] + (span[2][2] - span[0][1]) * 3 / 4]
  await drag("flow", [early, 0.3], [late, 0.7])
  state = await read("flow")
  near(state.brushed, { x: [early, late] }, "A brush along the times of a process", 1e-2)
  dragged(state.events, "A drag along the times of a process")
  await drawnAt("flow", state, "A brush along the times of a process")

  await auditMountedChart(page, "main")

  // Every mount answers the same question: the axes its request can brush, or that it has none.
  const every = [...furnishedCharts, ...recordCharts].map(([kind, mount]) => ({ kind, mount, request: chartFeedRequest(kind)[0] }))
  const answers = await page.evaluate(async charts => {
    const main = document.querySelector("main"), found = {}, brush = { brush: true }
    /** The brushes a chart mounts with these axes, or nothing when it refuses them. */
    const ask = async ({ kind, mount, request }, axes) => {
      const host = main.appendChild(document.createElement("div"))
      let chart
      try {
        chart = await window.feeds[mount](host, { ...request, title: kind, axes })
        return Array.from(host.querySelectorAll("[data-chart-brush]"), group => group.dataset.chartBrush).join(" ")
      } catch (error) {
        assert(!host.childElementCount)
        return undefined
      } finally {
        chart?.dispose()
        host.remove()
      }
    }
    function assert(ok) { if (!ok) throw Error("A refused mount left its drawing behind") }
    for (const chart of charts) {
      const answer = await ask(chart, { x: brush, y: brush }) ?? await ask(chart, { x: brush }) ?? await ask(chart, { y: brush }) ?? "none";
      (found[answer] ??= []).push(chart.kind)
    }
    return found
  }, every)
  assert.deepEqual(answers, {
    none: ["treemap", "pie", "donut", "gauge", "funnel", "geo-frame", "geo-custom-chart", "choropleth", "proportional-symbol-map",
      "flow-map", "tile-map", "distance-cartogram", "word-cloud", "motif-braid", "dependency-forest", "resolution-atlas", "boundary-loom", "radar", "tree",
      "chord", "sankey", "circle-pack", "orbit", "network", "trajectories", "weighted-matrix", "weighted-network"],
    x: ["histogram", "likert", "swimlane", "process", "intersections"],
    xy: ["heatmap", "bubble", "quadrant", "candlestick", "plot"],
    y: ["waterfall", "bump", "area", "difference", "stacked-area", "multi-axis-line", "grouped-bar", "stacked-bar", "dot", "swarm", "box", "violin"],
    // One brush for each of the lesson's three measures.
    "y y y": ["parallel-coordinates"]
  })
  assert.equal(every.length, Object.values(answers).flat().length)

  console.log(browserEngine + " drew, moved, resized and cleared the brush a request's axes ask for, with a pointer and with keys, on charts of points, bars, areas, plots, bins and cells, " +
    "read the marks under it, heard each drag as it went and once when it settled, kept what was brushed through new data, sizes and themes, set it with brush(), " +
    "checked each refusal, brushed lines, bars, a path and a scatterplot from the other hosts, a waterfall, the places of a bump chart, the right axis of two, " +
    "each measure of parallel coordinates, the counts of intersections and the times of a process, and asked all " + every.length + " mounts which axes a request can brush")
}, pkg, extras)
