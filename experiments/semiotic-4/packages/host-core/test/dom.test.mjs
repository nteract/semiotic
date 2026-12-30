// The parts of the host core that touch a document, on jsdom. Placement and
// real pointer events are exercised in a browser by the host checks; these
// tests pin the behaviour every host shares.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { test } from "node:test"
import { HostError } from "../dist/core/errors.js"
import { navigationIntent, rovingMarks } from "../dist/core/keyboard.js"
import { columnSeries } from "../dist/core/column-chart.js"
import { keyedTable, TABLE_PAGE_SIZE } from "../dist/core/keyed-table.js"
import { retainSeries, seriesFilter, seriesLegend, settleHidden } from "../dist/core/series.js"
import { statusRegion } from "../dist/core/status.js"
import { admitSvg } from "../dist/core/svg-admission.js"
import { beside } from "../dist/core/beside.js"
import { brushOverlay } from "../dist/core/brush-surface.js"
import { chartBrushes } from "../dist/core/brush.js"
import { chartObservations } from "../dist/core/observations.js"
import { createTooltip } from "../dist/core/tooltip.js"
import { linkViews } from "../dist/core/link-charts.js"
import { createLinkedDashboard } from "../dist/core/linked-dashboard.js"

const { JSDOM } = createRequire(import.meta.url)("jsdom")
test("context placement is validated before staging and has a stable reading order", async () => {
  const { document } = new JSDOM("<main/>").window
  const host = document.querySelector("main")
  const dashboard = createLinkedDashboard(host, {}, async (_, views, options) => {
    assert.equal("context" in options, false)
    return { dispose() {} }
  })
  const panels = ["a", "key", "b"].map(id => ({ id, label: id }))
  const fixed = { panel: "key", width: 284 }
  for (const context of [null, { ...fixed, panel: "other" }, { ...fixed, width: Infinity },
    { ...fixed, width: 0 }, { ...fixed, side: "above" }, { ...fixed, narrow: "end" }]) {
    await assert.rejects(dashboard.replaceGrid("s", panels, () => assert.fail(), { context }), /context/)
  }
  await assert.rejects(dashboard.replaceGrid("s", [panels[1]], () => assert.fail(), { context: fixed }), /main panel/)
  for (const side of ["start", "end"]) for (const narrow of ["above", "below"]) {
    await dashboard.replaceGrid("s", panels, () => ({ chart: { dispose() {} } }),
      { context: { ...fixed, side, narrow } })
    assert.equal(host.textContent, narrow === "above" ? "keyab" : "abkey")
    assert.equal(host.firstChild.style.flexDirection, (side === "start") === (narrow === "above") ? "row" : "row-reverse")
  }
  dashboard.dispose()
})

test("a failed or cancelled grid releases registered charts and stops mounting panels", async () => {
  const { document } = new JSDOM("<main>Initial</main>").window
  const container = document.querySelector("main")
  const dashboard = createLinkedDashboard(container, {}, () => assert.fail("Unexpected publication"))
  const panels = [{ id: "north", label: "North" }, { id: "east", label: "East" }]
  const built = []
  const released = []
  const mount = (id, ready) => {
    built.push(id)
    return { chart: { ready, dispose() { released.push(id) } } }
  }
  const incomplete = [panels[0]]
  incomplete[2] = panels[1]
  await assert.rejects(dashboard.replaceGrid("days", incomplete,
    (_, { id }) => mount(id)), /grid panel/)
  assert.deepEqual(built, [])
  await assert.rejects(dashboard.replaceGrid("days", panels,
    (_, { id }) => mount(id, Promise.reject(Error("renderer failed")))), /renderer failed/)
  assert.deepEqual(released, ["north"])
  let finish
  const ready = new Promise(resolve => { finish = resolve })
  const pending = dashboard.replaceGrid("days", panels, (_, { id }) => mount(id, ready))
  await Promise.resolve()
  dashboard.dispose()
  finish()
  await assert.rejects(pending, /disposed/)
  assert.deepEqual(built, ["north", "north"])
  assert.deepEqual(released, built)
  assert.equal(container.textContent, "Initial")
})

test("only the live dashboard publishes, including during a failed swap and disposal", async () => {
  const { document } = new JSDOM("<main></main>").window
  const container = document.querySelector("main")
  const changes = []
  const report = { onChange: value => changes.push(value) }
  const dashboard = createLinkedDashboard(container, {}, async (scope, _, { onChange }) => {
    onChange("joining")
    return { state: () => scope, publish: onChange, dispose: () => onChange("closing") }
  })
  const { links } = await dashboard.replace("first", () => ({}), report)
  const swap = container.replaceChildren
  container.replaceChildren = () => {
    links.publish("swapping")
    throw Error("detached")
  }
  await assert.rejects(dashboard.replace("failed", () => ({}), report), /detached/)
  links.publish("still current")
  container.replaceChildren = swap
  const next = await dashboard.replace("second", () => ({}), report)
  links.publish("retired")
  next.links.publish("live")
  dashboard.dispose()
  dashboard.dispose()
  next.links.publish("disposed")
  assert.deepEqual(changes, ["first", "still current", "second", "live"])
})

test("an axis-aligned line or point can have zero area and still be covered", () => {
  const vertical = { left: 280, right: 280, top: 112, bottom: 135 }
  for (const mark of [vertical, { ...vertical, bottom: 112 }]) {
    const box = beside(320, 210, 300, 50, mark)
    assert.ok(box.top + 50 <= mark.top || box.top >= mark.bottom)
  }
  const horizontal = { left: 112, right: 135, top: 280, bottom: 280 }
  const box = beside(210, 320, 50, 300, horizontal)
  assert.ok(box.left + 50 <= horizontal.left || box.left >= horizontal.right)
})

function page() {
  const { window } = new JSDOM("<!doctype html><body><button id=outside>Outside</button><div id=plot></div></body>")
  return { window, doc: window.document, plot: window.document.getElementById("plot") }
}

test("reusing a view configuration cannot swap out a linked chart behind the index", async () => {
  const { plot } = page()
  function mount(value) {
    const rows = [{ id: "A", cells: [1, value], shape: { kind: "point", x: 5, y: 5, radius: 1 } }]
    const evidence = { width: 100, height: 80, plot: {} }
    return {
      state: () => ({ sourceRevision: 1, generation: 0, selected: null, hovered: null, focused: null }),
      subscribe: () => () => {},
      highlightSurface: () => ({ element: plot, readMarks: () => ({ rows, evidence }) }),
      semanticScene: () => ({ sourceRevision: 1, evidence, table: { rows } }),
    }
  }
  const spec = { chart: mount(5), members: row => ["sale-" + row.cells[1]] }
  const pending = linkViews("sales", { daily: spec }, {}, new Map(), async () => ({ publish: () => ({}), dispose() {} }))
  spec.chart = mount(11)
  const links = await pending
  try {
    spec.chart = mount(27)
    const first = links.reading()
    assert.deepEqual((await first.page("daily", 0, 1)).table.rows[0].cells, [1, 5])
    assert.deepEqual(first.members("daily", "A"), ["sale-5"])
    spec.members = row => [row.cells[1]]
    spec.records = id => ["order-" + id]
    await links.refresh()
    const next = links.reading()
    assert.equal(first.isCurrent(), false)
    assert.deepEqual((await next.page("daily", 0, 1)).table.rows[0].cells, [1, 5])
    assert.deepEqual(next.members("daily", "A"), ["order-5"])
  } finally { links.dispose() }
})

test("a linked reading follows one publication across independently numbered, delayed views", async () => {
  const { plot } = page()
  const rows = [{ id: "one", shape: { kind: "point", x: 5, y: 5, radius: 1 } }]
  const evidence = { width: 100, height: 80, plot: {} }
  function view(sourceRevision) {
    let state = { sourceRevision, generation: 1, selected: null, hovered: null, focused: null }
    let notify
    return { members: "id", chart: {
      state: () => state,
      subscribe(listener) { notify = listener; return () => { notify = undefined } },
      change(patch) { state = { ...state, ...patch }; notify?.(state) },
      highlightSurface: () => ({ element: plot, markRevision: () => 1, readMarks: () => ({ rows, evidence }) }),
      semanticScene: () => ({ sourceRevision: state.sourceRevision, evidence }),
    } }
  }
  const a = view(7), b = view(19)
  const links = await linkViews("sales", { a, b }, {}, new Map(), async () => ({ publish: () => ({}), dispose() {} }))
  try {
    const before = links.reading()
    assert.equal((await before.page("a", 0, 1)).sourceGeneration, 1)
    assert.equal((await before.page("b", 0, 1)).sourceRevision, 19)
    await assert.rejects(before.page("constructor", 0, 1), /Unknown linked view/)
    b.chart.change({ presentationRevision: 2 })
    assert.equal(before.isCurrent(), true)
    const pending = before.page("a", 0, 1)
    // The sibling's cached marks stay unchanged, even across a return to 19.
    b.chart.change({ sourceRevision: 20 })
    b.chart.change({ sourceRevision: 19 })
    assert.equal(await pending, null)
    assert.equal(before.members("b", "one"), undefined)
    assert.deepEqual(links.reading().members("b", "one"), ["one"])
    const old = links.reading()
    b.chart.change({ generation: 2 })
    assert.equal(links.reading(), null)
    await links.refresh()
    assert.equal(old.isCurrent(), false)
    for (const patch of [
      { sourceGeneration: 3 }, { sourceRevision: 20 },
      { evidence: { presentation: { presentedRevision: 18 } } },
    ]) {
      b.chart.semanticScene = () => ({ sourceRevision: 19, evidence, ...patch })
      const reading = links.reading()
      assert.equal(await reading.page("b", 0, 1), null)
      assert.equal(await reading.page("a", 0, 1), null)
      assert.equal(reading.isCurrent(), false)
    }
    b.chart.semanticScene = async () => { throw Error("Lost worker") }
    await assert.rejects(links.reading().page("b", 0, 1), /Lost worker/)
    const retired = links.reading().page("b", 0, 1)
    links.suspend()
    assert.equal(links.reading(), null)
    assert.equal(await retired, null)
  } finally { links.dispose() }
})
test("legend locks follow names through reorder, release independently and survive a preview", () => {
  const { doc, plot, window } = page()
  const legend = seriesLegend(plot, "Visits", () => {})
  doc.body.append(legend.element)
  const show = labels => legend.update(labels.map(label => ({ label, fill: "red" })), (_, fill) => fill)
  show(["Day", "Night", "Evening"])
  const [day, night, evening] = legend.element.querySelectorAll("button")
  day.click()
  night.click()
  evening.focus()
  assert.deepEqual(legend.state(), { locked: ["Day", "Night"], preview: "Evening" })
  assert.deepEqual([...legend.indices()], [0, 1, 2])
  day.dispatchEvent(new window.Event("pointermove"))
  assert.equal(legend.state().preview, "Day")
  day.dispatchEvent(new window.Event("pointerleave"))
  assert.equal(legend.state().preview, "Evening")
  evening.blur()
  show(["Evening", "Night", "Day"])
  assert.deepEqual([...legend.indices()], [1, 2])
  assert.equal(day.getAttribute("aria-pressed"), "true")
  night.click()
  assert.deepEqual([...legend.indices()], [2])
  night.click()
  show(["Evening", "Night"])
  show(["Day", "Night", "Evening"])
  assert.deepEqual(legend.state().locked, ["Night"])
  press(window, night, "Escape")
  assert.equal(legend.indices(), undefined)
  legend.dispose()
  night.click()
  assert.equal(legend.indices(), undefined)
  assert.equal(doc.querySelector('[role="toolbar"]'), null)
})

test("a legend keeps the remaining preview when the other input leaves or loses its key", () => {
  const { doc, plot, window } = page()
  const legend = seriesLegend(plot, "Visits", () => {})
  doc.body.append(legend.element)
  const show = labels => legend.update(labels.map(label => ({ label, fill: "red" })), (_, fill) => fill)
  show(["Night", "Day"])
  const [night, day] = legend.element.querySelectorAll("button")
  const hover = () => day.dispatchEvent(new window.Event("pointermove"))
  hover()
  night.focus()
  assert.equal(legend.state().preview, "Night")
  night.blur()
  assert.deepEqual(legend.state(), { locked: [], preview: "Day", hovered: true })
  day.click()
  night.focus()
  night.blur()
  hover()
  assert.deepEqual(legend.state(), { locked: ["Day"], preview: undefined })
  day.dispatchEvent(new window.Event("pointerleave"))
  hover()
  press(window, day, "Escape")
  hover()
  assert.deepEqual(legend.state(), { locked: [], preview: undefined })
  day.dispatchEvent(new window.Event("pointerleave"))
  hover()
  night.focus()
  hover()
  assert.equal(legend.state().preview, "Day")
  show(["Night"])
  assert.equal(doc.activeElement, night)
  assert.equal(legend.state().preview, "Night")
  assert.deepEqual([...legend.indices()], [0])
  legend.dispose()
})

test("a replacement legend key previews the series that receives focus", () => {
  const { doc, plot } = page()
  const legend = seriesLegend(plot, "Visits", () => {})
  doc.body.append(legend.element)
  const show = labels => legend.update(labels.map(label => ({ label, fill: "red" })), (_, fill) => fill)
  show(["Day", "Night"])
  legend.element.lastElementChild.focus()
  assert.equal(legend.state().preview, "Night")
  show(["Day"])
  assert.equal(doc.activeElement, legend.element.firstElementChild)
  assert.equal(legend.state().preview, "Day")
  assert.deepEqual([...legend.indices()], [0])
  doc.activeElement.blur()
  assert.equal(legend.indices(), undefined)
  legend.dispose()
})

const box = { left: 10, top: 10, width: 8, bottom: 18 }
const press = (window, target, key, init = {}) => {
  const event = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

test("Escape anywhere in the document dismisses a showing tooltip and is left for other handlers", () => {
  const { window, doc, plot } = page()
  let dismissed = 0
  const tip = createTooltip(plot, { idPrefix: "tip-", plain: "color:black", onDismiss: () => dismissed++ })
  plot.append(tip.element)
  assert.equal(tip.element.getAttribute("role"), "tooltip")
  assert.equal(tip.visible, false)
  // Not showing: the key is not the tooltip's.
  press(window, doc.body, "Escape")
  assert.equal(dismissed, 0)
  tip.show("west\nx: 1", box)
  assert.equal(tip.visible, true)
  assert.equal(tip.element.textContent, "west\nx: 1")
  assert.equal(plot.getAttribute("aria-describedby"), tip.element.id)
  // Focus is outside the chart. Another key does nothing.
  doc.getElementById("outside").focus()
  press(window, doc.activeElement, "a")
  assert.equal(tip.visible, true)
  const escape = press(window, doc.activeElement, "Escape")
  assert.equal(tip.visible, false)
  assert.equal(dismissed, 1)
  assert.equal(escape.defaultPrevented, false, "a dialog around the chart still closes")
  assert.equal(plot.hasAttribute("aria-describedby"), false)
  assert.equal(tip.element.textContent, "")
  // The listener is gone until the tooltip shows again.
  press(window, doc.body, "Escape")
  assert.equal(dismissed, 1)
})

test("a tooltip describes one element at a time and leaves nothing behind", () => {
  const { window, doc, plot } = page()
  const tip = createTooltip(plot, { idPrefix: "tip-", plain: "color:black" })
  const other = createTooltip(plot, { idPrefix: "tip-", plain: "color:black" })
  assert.notEqual(tip.element.id, other.element.id)
  plot.append(tip.element)
  const a = doc.createElement("span"), b = doc.createElement("span")
  plot.append(a, b)
  tip.show("a", box, undefined, a)
  tip.show("b", box, undefined, b)
  assert.equal(a.hasAttribute("aria-describedby"), false)
  assert.equal(b.getAttribute("aria-describedby"), tip.element.id)
  let dismissed = 0
  const counted = createTooltip(plot, { idPrefix: "tip-", plain: "", onDismiss: () => dismissed++ })
  counted.show("c", box)
  counted.dispose()
  tip.dispose()
  press(window, doc.body, "Escape")
  assert.equal(dismissed, 0, "a disposed tooltip no longer listens")
  assert.equal(b.hasAttribute("aria-describedby"), false)
  assert.equal(tip.element.isConnected, false)
})

test("Escape clears a linked hover with no tooltip text until the host is disposed", () => {
  const { doc, window, plot } = page()
  const observations = chartObservations()
  let dismissed = 0
  const tip = createTooltip(plot, { idPrefix: "tip-", plain: "", observations,
    onDismiss() { dismissed++; observations.update({ hovered: null }) } })
  const hovered = { id: "north", cells: ["North", "5"] }
  observations.update({ hovered })
  tip.show("", box)
  assert.equal(tip.visible, false)
  assert.equal(plot.hasAttribute("aria-describedby"), false)
  press(window, doc.body, "Escape")
  press(window, doc.body, "Escape")
  assert.equal(dismissed, 1)
  observations.update({ hovered })
  tip.dispose()
  press(window, doc.body, "Escape")
  assert.equal(dismissed, 1)
})

test("a tooltip is tagged first on the reading that starts a run of hovers and continuing after", () => {
  const { doc, plot } = page()
  let time = 0
  const tip = createTooltip(plot, { idPrefix: "tip-", plain: "color:black", now: () => time })
  plot.append(tip.element)
  const run = () => tip.element.getAttribute("data-semiotic-hover-run")
  assert.equal(run(), null)
  tip.show("A: 4", box)
  assert.equal(run(), "first")
  // A redraw of the same reading is the same hover.
  tip.show("A: 4", box)
  tip.reposition(box)
  assert.equal(run(), "first")
  tip.show("B: 7", box)
  assert.equal(run(), "continuing")
  tip.hide()
  assert.equal(run(), null)
  time = 300
  tip.show("C: 1", box)
  assert.equal(run(), "continuing")
  tip.hide()
  time = 601
  tip.show("C: 1", box)
  assert.equal(run(), "first")
  tip.hide()
  time += 301
  tip.show("Same label", box, undefined, plot, "west")
  tip.show("Revised label", box, undefined, plot, "west")
  assert.equal(run(), "first", "rewording the hovered mark keeps its run")
  tip.show("Revised label", box, undefined, plot, "east")
  assert.equal(run(), "continuing", "two Canvas marks can have the same reading")
  // The same words on another element are another reading.
  const other = doc.createElement("span")
  plot.append(other)
  tip.show("C: 1", box, undefined, other)
  assert.equal(run(), "continuing")
  tip.dispose()
})

test("a wrapped reading stays beside a wide mark when the smallest overlap would cover its anchor", () => {
  const { plot } = page()
  const tip = createTooltip(plot, { idPrefix: "tip-", plain: "" })
  plot.append(tip.element)
  plot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 240, height: 200 })
  Object.defineProperties(plot, {
    clientWidth: { value: 240 }, offsetWidth: { value: 240 },
    clientHeight: { value: 200 }, offsetHeight: { value: 200 }
  })
  const fitted = () => Number.parseInt(tip.element.style.getPropertyValue("--semiotic-tooltip-fit"))
  Object.defineProperties(tip.element, {
    offsetWidth: { get: () => fitted() || 240 },
    offsetHeight: { get: () => !fitted() ? 58 : fitted() < 88 ? 210 : 106 }
  })
  tip.show("A complete reading", { left: 24, top: 50, width: 192, bottom: 150 })
  assert.equal(tip.element.offsetWidth, 88)
  assert.equal(tip.element.style.left, "152px")
  assert.equal(tip.element.style.top, "47px")
})

test("an unthemed tooltip wears its plain look, and a theme replaces or overlays it", () => {
  const { plot } = page()
  const theme = { paint: "resolved", variables: { "--semiotic-tooltip-bg": "#101010", "--semiotic-tooltip-text": "#fafafa",
    "--semiotic-tooltip-radius": "2px", "--semiotic-tooltip-padding": "2px 4px", "--semiotic-font-family": "sans-serif" } }
  const replaced = createTooltip(plot, { idPrefix: "tip-", plain: "background:white;padding:4px 8px" })
  assert.equal(replaced.element.style.background, "white")
  assert.equal(replaced.element.style.position, "absolute")
  assert.equal(replaced.element.style.pointerEvents, "none")
  replaced.setTheme(theme)
  assert.equal(replaced.element.style.color, "rgb(250, 250, 250)")
  assert.notEqual(replaced.element.style.background, "white")
  assert.equal(replaced.element.style.padding, "2px 4px")
  assert.equal(replaced.element.style.position, "absolute")
  replaced.setTheme()
  assert.equal(replaced.element.style.background, "white")
  const kept = createTooltip(plot, { idPrefix: "tip-", plain: "z-index:1;background:white", plainUnderTheme: true })
  kept.setTheme(theme)
  assert.equal(kept.element.style.zIndex, "1")
  assert.equal(kept.element.style.color, "rgb(250, 250, 250)")
})

const source = (ids, value = id => "v" + id) => ({
  caption: "Trips data", columns: ["ID", "Value"], total: ids.length,
  rows: (offset, limit) => ids.slice(offset, offset + limit).map(id => ({ id, cells: [String(id), value(id)] }))
})

test("column charts count each boundary once and preserve source order and missing values", () => {
  const histogram = columnSeries([-2, -1, 0, 2, null, ""])
  assert.deepEqual(histogram.points, [{ label: "[-2, 0)", value: 2 }, { label: "[0, 2]", value: 2 }])
  assert.equal(columnSeries([0, 0, 0]).points[0].value, 3)
  assert.equal(columnSeries([null, ""]), undefined)
  assert.equal(columnSeries(["id1", "id2"]), undefined)
  assert.deepEqual(columnSeries(["beta", "alpha", "beta"]).points,
    [{ label: "beta", value: 2 }, { label: "alpha", value: 1 }])
  assert.deepEqual(columnSeries([7, 0, -5], "line").points.map(p => p.value), [7, 0, -5])
  assert.deepEqual(columnSeries([7, null, 0], "line").points.map(p => p.value), [7, null, 0])
})

test("a paged chart summarizes only its current page and keeps keyboard focus on updates", () => {
  const { doc } = page()
  const table = keyedTable(doc, { pageSize: 3 })
  doc.body.append(table.element)
  const data = source([1, 2, 3, 4], String)
  table.prepare(data)()
  const chart = table.element.querySelector("[data-column-chart]")
  assert.match(chart.getAttribute("aria-label"), /Value .*this page.* histogram/)
  assert.equal(table.element.querySelectorAll("[data-column-chart]").length, 1)
  chart.focus()
  table.prepare({ ...data, summaries: [false, "line"] })()
  assert.equal(doc.activeElement, chart)
  assert.equal(chart.dataset.columnChart, "line")
  table.next.click()
  assert.equal(table.element.querySelector("[data-column-chart]"), null)
  table.dispose()
})

test("a disclosure draws only the latest page when opened and releases the charts on close", () => {
  const { doc, window } = page()
  const disclosure = doc.createElement("details")
  const table = keyedTable(doc, { disclosure })
  disclosure.append(table.element)
  doc.body.append(disclosure)
  table.prepare(source([1, 2, 3], String))()
  const chart = () => disclosure.querySelector("[data-column-chart]")
  assert.equal(chart(), null)
  table.prepare({ ...source([3, 4], String), summaries: [false, "line"] })()
  disclosure.open = true
  disclosure.dispatchEvent(new window.Event("toggle"))
  assert.equal(chart().dataset.columnChart, "line")
  disclosure.open = false
  disclosure.dispatchEvent(new window.Event("toggle"))
  assert.equal(chart(), null)
  table.dispose()
})

test("a table follows typed keys across paging, reordering, removal and disposal", () => {
  const { doc, window } = page()
  const actions = []
  const table = keyedTable(doc, { pageSize: 2, onActivate: id => actions.push(id) })
  doc.body.append(table.element)
  const controls = () => [...table.element.querySelectorAll("tbody button")]
  table.prepare(source([1, "1", 3]))()
  const [first, second] = controls()
  assert.deepEqual(controls().map(b => b.tabIndex), [0, -1])
  first.focus()
  press(window, first, "ArrowDown")
  assert.equal(doc.activeElement, second)
  second.click()
  table.track(1, "1")
  assert.equal(first.getAttribute("aria-pressed"), "true")
  assert.equal(second.closest("tr").getAttribute("aria-current"), "true")
  table.prepare(source(["1", 1, 3], () => "new"))()
  assert.equal(doc.activeElement, second)
  assert.equal(controls()[0], second)
  assert.equal(second.getAttribute("aria-label"), "ID 1, Value new")
  press(window, second, "End")
  assert.equal(doc.activeElement, first)
  first.click()
  press(window, first, "Home")
  assert.equal(doc.activeElement, second)
  table.next.click()
  assert.equal(doc.activeElement, controls()[0])
  second.click()
  table.track(1, null)
  assert.equal(table.offset, 2)
  table.previous.click()
  assert.equal(controls()[1].getAttribute("aria-pressed"), "true")
  table.prepare(source([1]))()
  assert.equal(doc.activeElement, controls()[0])
  table.prepare(source([]))()
  assert.equal(doc.activeElement, table.element)
  table.prepare(source([1]))()
  const [last] = controls()
  assert.equal(last.tabIndex, 0, "the same ID can come back after an empty window")
  table.dispose()
  last.click()
  assert.deepEqual(actions, ["1", 1])
})

test("unplotted rows are readable but inert and partial pins remain distinct", () => {
  const { doc } = page()
  const actions = []
  const table = keyedTable(doc, { onActivate: id => actions.push(id) })
  const rows = [{ id: "gap", cells: ["absent"], selectable: false }, { id: "team", cells: ["two"], pressed: "mixed" }]
  table.prepare({ ...source([1, 2]), rows: () => rows })()
  table.track("gap", null)
  const [gap, team] = table.element.querySelectorAll("button")
  assert.equal(gap.getAttribute("aria-disabled"), "true")
  assert.equal(gap.getAttribute("aria-pressed"), "false")
  assert.equal(team.getAttribute("aria-pressed"), "mixed")
  gap.click()
  team.click()
  assert.deepEqual(actions, ["team"])
  table.prepare(source(["gap"]))()
  gap.click()
  assert.deepEqual(actions, ["team", "gap"])
})

test("what a legend hides is settled against the names there are, and is never all of them", () => {
  const settle = (hidden, names) => [...settleHidden(hidden, names)]
  assert.deepEqual(settle(["b"], ["a", "b", "c"]), ["b"])
  assert.deepEqual(settle(["c", "a"], ["a", "b", "c"]), ["c", "a"])
  // A name that left the data is forgotten.
  assert.deepEqual(settle(["b", "gone"], ["a", "b"]), ["b"])
  // Hiding every name there is shows them all.
  assert.deepEqual(settle(["a", "b"], ["a", "b"]), [])
  assert.deepEqual(settle(["a", "gone"], ["a"]), [])
  assert.deepEqual(settle(["a"], []), [])
  assert.deepEqual(settle([], ["a"]), [])
})

test("a filtering legend shows what is hidden, asks for one turn and keeps focus through an update", () => {
  const { doc, plot, window } = page()
  const asked = []
  const legend = seriesFilter(plot, "Visits", label => asked.push(label))
  doc.body.append(legend.element)
  const series = ["Day", "Evening", "Night"].map(label => ({ label, fill: "red" }))
  const color = index => ["teal", "orange", "green"][index]
  const read = () => Array.from(legend.element.querySelectorAll("button"), button => [button.value, button.getAttribute("aria-pressed"),
    button.firstElementChild.style.backgroundColor, button.lastElementChild.style.textDecorationLine])
  legend.update(series, color, new Set())
  assert.equal(legend.element.getAttribute("aria-label"), "Show or hide a series in Visits")
  assert.deepEqual(read(), [["Day", "true", "teal", "none"], ["Evening", "true", "orange", "none"], ["Night", "true", "green", "none"]])
  const [day, evening, night] = legend.element.querySelectorAll("button")
  // The legend asks. Whoever owns the drawing decides, and says so in the next update.
  evening.focus()
  evening.click()
  assert.deepEqual(asked, ["Evening"])
  assert.equal(evening.getAttribute("aria-pressed"), "true")
  legend.update(series, color, new Set(["Evening"]))
  assert.deepEqual(read()[1], ["Evening", "false", "transparent", "line-through"])
  assert.equal(doc.activeElement, evening)
  // Escape asks for every series back, and only while one is hidden.
  press(window, evening, "Escape")
  assert.deepEqual(asked, ["Evening", undefined])
  legend.update(series, color, new Set())
  press(window, evening, "Escape")
  assert.equal(asked.length, 2)
  // A hidden name the data no longer has does not count as hiding.
  legend.update(series, color, new Set(["Weekend"]))
  press(window, evening, "Escape")
  assert.equal(asked.length, 2)
  // A reordered entry keeps focus. One that left hands it to the first.
  legend.update([series[1], series[0], series[2]], color, new Set())
  assert.equal(doc.activeElement, evening)
  assert.deepEqual(read().map(([name]) => name), ["Evening", "Day", "Night"])
  night.focus()
  legend.update(series.slice(0, 2), color, new Set())
  assert.equal(doc.activeElement, day)
  assert.equal(legend.element.querySelectorAll("button").length, 2)
  legend.update([], color, new Set())
  assert.equal(legend.element.style.display, "none")
  legend.dispose()
  day.click()
  assert.equal(asked.length, 2)
  assert.equal(doc.querySelector('[role="toolbar"]'), null)
})

test("palette slots follow surviving names through all small changes, even a leading insertion", () => {
  const orders = names => [[], ...names.flatMap(name => orders(names.filter(n => n !== name)).map(rest => [name, ...rest]))]
  const assign = (prev, names) => retainSeries(prev, names.map(label => ({ label })), slot => "slot" + slot)
  const cases = orders(["a", "b", "c", "d"])
  for (const before of cases) {
    const old = assign([], before)
    for (const after of cases) {
      const next = assign(old, after)
      assert.deepEqual(next.map(s => s.label), after)
      assert.equal(new Set(next.map(s => s.paletteIndex)).size, next.length)
      for (const item of next) {
        assert.ok(item.paletteIndex < Math.max(before.length, after.length))
        if (before.includes(item.label)) assert.deepEqual(item, old[before.indexOf(item.label)])
      }
    }
  }
})

test("a record keeps its table row across updates, and focus with it", () => {
  const { doc } = page()
  const table = keyedTable(doc, { rowAttribute: "data-record-id" })
  doc.body.append(table.element)
  table.prepare(source([1, 2, 3]))()
  assert.equal(table.element.caption.textContent, "Trips data")
  assert.deepEqual(Array.from(table.element.tHead.rows[0].cells, cell => [cell.tagName, cell.scope, cell.textContent]),
    [["TH", "col", "ID"], ["TH", "col", "Value"]])
  const body = table.element.tBodies[0]
  const [one, two, three] = body.rows
  two.tabIndex = 0
  two.focus()
  table.prepare(source([3, 2, 4], id => "w" + id))()
  assert.deepEqual(Array.from(body.rows, row => row.getAttribute("data-record-id")), ["3", "2", "4"])
  assert.equal(body.rows[0], three)
  assert.equal(body.rows[1], two)
  assert.equal(one.isConnected, false)
  assert.equal(two.cells[1].textContent, "w2")
  assert.equal(doc.activeElement, two)
  assert.equal(table.element.tFoot, null, "a table that fits one page has no paging controls")
})

test("a refused update changes nothing", () => {
  const { doc } = page()
  const table = keyedTable(doc)
  table.prepare(source([1, 2]))()
  const before = table.element.outerHTML
  assert.throws(() => table.prepare({ ...source([1, 2, 3]), rows() { throw new Error("stale") } }), /stale/)
  assert.equal(table.element.outerHTML, before)
  // Preparing without committing is also invisible.
  table.prepare(source([9]))
  assert.equal(table.element.outerHTML, before)
})

test("more than a page of records gains paging, and every record stays reachable", () => {
  const { doc } = page()
  const ids = Array.from({ length: 2 * TABLE_PAGE_SIZE + 5 }, (_, i) => i)
  const table = keyedTable(doc)
  doc.body.append(table.element)
  table.prepare(source(ids))()
  const body = table.element.tBodies[0]
  const shown = () => Array.from(body.rows, row => Number(row.cells[0].textContent))
  assert.equal(body.rows.length, TABLE_PAGE_SIZE)
  assert.equal(table.previous.disabled, true)
  assert.equal(table.next.disabled, false)
  assert.equal(table.summary.textContent, "Rows 1–100 of 205")
  assert.equal(table.summary.getAttribute("role"), "status")
  assert.equal(table.element.tFoot.rows[0].cells[0].colSpan, 2)
  const seen = new Set(shown())
  table.next.click()
  assert.equal(table.offset, TABLE_PAGE_SIZE)
  for (const id of shown()) seen.add(id)
  table.next.click()
  assert.deepEqual(shown(), [200, 201, 202, 203, 204])
  assert.equal(table.next.disabled, true)
  assert.equal(table.summary.textContent, "Rows 201–205 of 205")
  for (const id of shown()) seen.add(id)
  assert.equal(seen.size, ids.length)
  // The page is clamped when the data shrinks under it.
  table.prepare(source(ids.slice(0, 150)))()
  assert.equal(table.offset, TABLE_PAGE_SIZE)
  assert.equal(body.rows.length, 50)
  table.prepare(source(ids.slice(0, 40)))()
  assert.equal(table.offset, 0)
  assert.equal(table.element.tFoot, null)
})

test("a host can place the paging controls after the table and answer page turns itself", () => {
  const { doc } = page()
  const turns = []
  const table = keyedTable(doc, {
    pageSize: 2, controls: "after",
    summary: (offset, shown, total) => shown + " from " + offset + " of " + total,
    onPage: offset => { turns.push(offset); table.prepare(source([1, 2, 3, 4, 5]), offset)() }
  })
  doc.body.append(table.element, table.controls)
  table.prepare(source([1, 2, 3, 4, 5]))()
  assert.equal(table.controls.hidden, false)
  assert.equal(table.element.tFoot, null)
  assert.equal(table.summary.textContent, "2 from 0 of 5")
  table.next.click()
  table.next.click()
  table.previous.click()
  assert.deepEqual(turns, [2, 4, 2])
  assert.equal(table.summary.textContent, "2 from 2 of 5")
  table.prepare(source([1]))()
  assert.equal(table.controls.hidden, true)
  table.dispose()
  assert.equal(table.controls.isConnected, false)
  assert.equal(table.element.childNodes.length, 0)
})

const chart = marks => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g data-layer="marks">' +
  marks.map(id => `<circle data-source-id="${id}" tabindex="0" cx="1" cy="1" r="1" fill="#123456"/>`).join("") + "</g></svg>"

test("a chart is one tab stop that follows focus and survives a redraw", () => {
  const { window, doc, plot } = page()
  plot.append(admitSvg(doc, chart(["a", "b", "c", "d"])))
  const roving = rovingMarks(plot, "[data-source-id]", "data-source-id")
  const stops = () => Array.from(plot.querySelectorAll('[tabindex="0"]'), mark => mark.getAttribute("data-source-id"))
  const all = () => plot.querySelectorAll("[data-source-id]")
  roving.refresh()
  assert.deepEqual(stops(), ["a"])
  assert.deepEqual(Array.from(all(), mark => mark.getAttribute("tabindex")), ["0", "-1", "-1", "-1"])
  all()[2].focus()
  assert.deepEqual(stops(), ["c"])
  const intent = name => navigationIntent(new window.KeyboardEvent("keydown", { key: name }))
  assert.equal(roving.move(intent("ArrowRight"), doc.activeElement).getAttribute("data-source-id"), "d")
  assert.equal(roving.move(intent("ArrowRight"), doc.activeElement).getAttribute("data-source-id"), "d")
  assert.equal(roving.move(intent("Home"), doc.activeElement).getAttribute("data-source-id"), "a")
  assert.equal(roving.move(intent("End"), doc.activeElement).getAttribute("data-source-id"), "d")
  assert.deepEqual(stops(), ["d"])
  // The engine redraws every mark focusable. The stop stays on the same record.
  plot.replaceChildren(admitSvg(doc, chart(["a", "d", "e"])))
  roving.refresh()
  assert.deepEqual(stops(), ["d"])
  // Its record left: the first mark becomes the stop.
  plot.replaceChildren(admitSvg(doc, chart(["x", "y"])))
  roving.refresh()
  assert.deepEqual(stops(), ["x"])
  plot.replaceChildren()
  roving.refresh()
  assert.equal(roving.move(intent("End"), null), null)
  roving.dispose()
})

test("a published bar keeps its contributor IDs as data through SVG admission and serialization", () => {
  const { doc } = page()
  const source = `<svg xmlns="http://www.w3.org/2000/svg"><rect data-source-id="North" data-value="5"
    data-bar-trace='{"revision":4,"unit":"USD","aggregate":"sum","inputs":[{"sourceId":"a&amp;&lt;order&gt;","value":5}]}'
    data-unrecognized="private" onclick="alert(1)"/></svg>`
  const mounted = admitSvg(doc, source)
  const saved = new doc.defaultView.XMLSerializer().serializeToString(mounted)
  for (const svg of [mounted, new doc.defaultView.DOMParser().parseFromString(saved, "image/svg+xml")]) {
    const mark = svg.querySelector("rect")
    assert.equal(mark.getAttribute("data-source-id"), "North")
    assert.equal(mark.getAttribute("data-value"), "5")
    assert.deepEqual(JSON.parse(mark.getAttribute("data-bar-trace")), {
      revision: 4, unit: "USD", aggregate: "sum", inputs: [{ sourceId: "a&<order>", value: 5 }],
    })
    assert.equal(mark.hasAttribute("data-unrecognized"), false)
    assert.equal(mark.hasAttribute("onclick"), false)
  }
})

test("only the engines' SVG vocabulary reaches the page", () => {
  const { doc } = page()
  const svg = admitSvg(doc, `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="alert(1)" id="x" style="position:fixed" data-source-revision="4">
    <title>Trips</title>
    <g data-layer="marks" class="c">
      <rect x="1" y="2" width="3" height="4" fill="#0af" stroke="var(--brand-ink, #112233)" onclick="alert(2)"/>
      <circle cx="1" cy="1" r="1" data-record-id="7" data-selected="true" fill="url(#paint)" stroke="var(--semiotic-mark-outline, var(--brand-ink, #112233))"/>
      <path d="M0 0L1 1" fill="red" stroke="expression(alert(3))"/>
      <text x="1" y="1" xlink:href="javascript:alert(4)">Label &amp; more</text>
    </g></svg>`)
  assert.equal(svg.namespaceURI, "http://www.w3.org/2000/svg")
  assert.equal(svg.getAttribute("xmlns"), "http://www.w3.org/2000/svg")
  for (const dropped of ["onload", "id", "style"]) assert.equal(svg.hasAttribute(dropped), false, dropped)
  assert.equal(svg.getAttribute("data-source-revision"), "4")
  assert.equal(svg.querySelector("title").textContent, "Trips")
  const [rect, circle, path, text] = svg.querySelector("g").children
  assert.equal(svg.querySelector("g").hasAttribute("class"), false)
  assert.equal(rect.getAttribute("fill"), "#0af")
  assert.equal(rect.getAttribute("stroke"), "var(--brand-ink, #112233)")
  assert.equal(rect.hasAttribute("onclick"), false)
  assert.equal(circle.hasAttribute("fill"), false, "a URL paint server is not a paint the engines write")
  assert.equal(circle.getAttribute("stroke"), "var(--semiotic-mark-outline, var(--brand-ink, #112233))")
  assert.equal(circle.getAttribute("data-record-id"), "7")
  assert.equal(path.getAttribute("fill"), "red")
  assert.equal(path.hasAttribute("stroke"), false)
  assert.equal(text.attributes.length, 2)
  assert.equal(text.textContent, "Label & more")
  const refused = source => assert.throws(() => admitSvg(doc, source), error => error instanceof HostError && error.code === "unexpectedSvg")
  for (const element of ["script", "a", "foreignObject", "image", "use", "style", "animate", "set"]) {
    refused(`<svg xmlns="http://www.w3.org/2000/svg"><${element}/></svg>`)
  }
  refused('<svg xmlns="http://www.w3.org/2000/svg"><g><div xmlns="http://www.w3.org/1999/xhtml"/></g></svg>')
  refused('<html xmlns="http://www.w3.org/1999/xhtml"/>')
  refused("<svg><g/></svg>")
  refused("not markup")
})

test("a status region is polite while loading and an alert on failure", () => {
  const { doc } = page()
  const status = statusRegion(doc)
  assert.equal(status.element.tagName, "P")
  assert.equal(status.element.getAttribute("role"), "status")
  status.say("Loading interactive chart…")
  assert.equal(status.element.textContent, "Loading interactive chart…")
  status.fail("Interactive chart unavailable.", new HostError({ error: "wasmLoadFailed", status: 404 }, "Could not load static chart WASM (HTTP 404)"))
  assert.equal(status.element.getAttribute("role"), "alert")
  assert.equal(status.element.textContent, "Interactive chart unavailable. Could not load static chart WASM (HTTP 404)")
  status.fail("Chart unavailable.", { reason: "x" })
  assert.equal(status.element.textContent, "Chart unavailable. [object Object]")
  status.clear()
  assert.equal(status.element.getAttribute("role"), "status")
  assert.equal(status.element.textContent, "")
  assert.equal(statusRegion(doc, "div").element.tagName, "DIV")
})

test("a display watcher reports the screen and tells its host of a change", async () => {
  const { watchDisplay, systemInk } = await import("../dist/core/display.js")
  const { window } = page()
  // A document without media queries is an ordinary screen that never changes.
  const plain = watchDisplay(window, () => assert.fail("nothing changes"))
  assert.deepEqual(plain.state(), { ratio: 1, forcedColors: false, moreContrast: false })
  plain.dispose()

  const queries = new Map()
  window.devicePixelRatio = 2
  window.matchMedia = text => {
    const listeners = new Set()
    const list = { matches: false, addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f),
      fire() { for (const f of Array.from(listeners)) f() }, get listening() { return listeners.size } }
    queries.set(text, list)
    return list
  }
  const heard = []
  const watcher = watchDisplay(window, state => heard.push(state))
  assert.deepEqual(watcher.state(), { ratio: 2, forcedColors: false, moreContrast: false })
  queries.get("(forced-colors: active)").matches = true
  queries.get("(forced-colors: active)").fire()
  assert.deepEqual(heard.at(-1), { ratio: 2, forcedColors: true, moreContrast: false })
  // A resolution query matches one ratio: after it changes, the new ratio is watched.
  const first = queries.get("(resolution: 2dppx)")
  window.devicePixelRatio = 3
  first.fire()
  assert.equal(heard.at(-1).ratio, 3)
  assert.equal(first.listening, 0)
  assert.equal(queries.get("(resolution: 3dppx)").listening, 1)
  watcher.dispose()
  for (const list of queries.values()) assert.equal(list.listening, 0)
  queries.get("(prefers-contrast: more)").fire()
  assert.equal(heard.length, 2)

  // The probe reads three colors a Canvas can paint and leaves nothing behind.
  const host = window.document.getElementById("plot")
  const ink = systemInk(host)
  assert.deepEqual(Object.keys(ink), ["text", "background", "highlight"])
  for (const color of Object.values(ink)) assert.match(color, /^(rgb|#)/)
  assert.equal(host.childElementCount, 0)
})

test("a brush surface keeps to the plot, reads the axes on screen and is given to one brush", () => {
  const { window } = new JSDOM("<!doctype html><body><div id=chart><svg id=drawing></svg><p id=tip></p></div></body>")
  const { document } = window, chart = document.getElementById("chart")
  let shown
  const overlay = brushOverlay(chart, frame => document.getElementById("drawing").after(frame), () => shown)
  // Nothing is added to a chart nobody brushes.
  overlay.placed()
  assert.equal(chart.children.length, 2)
  const surface = overlay.surface(["x", "y"])
  assert.deepEqual([surface.target, surface.axes, surface.x, surface.y, surface.accent], [chart, ["x", "y"], undefined, undefined, "#121d28"])
  shown = { viewport: { width: 400, height: 200 }, plot: { x: 40, y: 20, width: 320, height: 150 }, x: [0, 10], y: null, accent: "#b00020" }
  const { frame } = surface
  assert.deepEqual([frame.previousElementSibling.id, frame.nextElementSibling.id, surface.layer], ["drawing", "tip", frame])
  assert.deepEqual([frame.style.left, frame.style.top, frame.style.width, frame.style.height, frame.style.pointerEvents], ["10%", "10%", "80%", "75%", "none"])
  frame.style.width = "320px"
  frame.style.height = "150px"
  assert.deepEqual([surface.plot, surface.x, surface.y, surface.accent],
    [{ width: 320, height: 150 }, { domain: [0, 10], range: [0, 320] }, undefined, "#b00020"])
  // Each draw moves the frame to the plot's new box and tells the brush.
  const heard = []
  const stop = surface.subscribe(() => heard.push("placed"), () => heard.push("closed"))
  shown = { ...shown, plot: { x: 80, y: 20, width: 280, height: 150 }, y: [5, 1] }
  overlay.placed()
  assert.deepEqual([heard, frame.style.left, surface.y.domain], [["placed"], "20%", [5, 1]])
  const release = surface.claim()
  assert.throws(() => overlay.surface(["x"]).claim(), /This chart already has a brush/)
  release()
  overlay.surface(["x"]).claim()
  stop()
  overlay.placed()
  assert.deepEqual(heard, ["placed"])
  surface.subscribe(() => heard.push("placed"), () => heard.push("closed"))
  overlay.dispose()
  overlay.dispose()
  overlay.placed()
  assert.deepEqual([heard, frame.isConnected], [["placed", "closed"], false])
  assert.throws(() => overlay.surface(["x"]), /Chart is disposed/)
})

test("a chart's brushes make one report keyed by axis, which code and keys move", () => {
  const { window } = new JSDOM("<!doctype html><body><div id=plot></div><div id=right></div></body>")
  const { document } = window
  const ground = (id, axes) => {
    const target = document.getElementById(id)
    let held = false
    return { target, layer: target, plot: { width: 200, height: 100 }, accent: "#b00020", ...axes,
      claim() {
        if (held) throw Error("This chart already has a brush")
        held = true
        return () => { held = false }
      },
      subscribe: () => () => {} }
  }
  const both = { x: { domain: [0, 10], range: [0, 200] }, y: { domain: [0, 50], range: [100, 0] } }
  const heard = []
  const brushes = chartBrushes([{ ground: ground("plot", both), keys: { x: "x", y: "y" }, label: "Days and visits brushed",
    settings: { x: { step: 1 } }, format: { x: day => "day " + day } }], (brushed, brushing) => heard.push([brushed, brushing]))
  const group = document.querySelector("#plot [data-chart-brush]")
  const sliders = () => Array.from(group.querySelectorAll("[role=slider]"), node => node.getAttribute("aria-label") + " = " + node.getAttribute("aria-valuetext"))
  assert.deepEqual([brushes.size, brushes.brushed(), brushes.regions(), heard, group.dataset.chartBrush, group.dataset.brushed, group.getAttribute("aria-label")],
    [1, null, [], [], "xy", "false", "Days and visits brushed"])
  // Code sets both axes of a rectangle together, in the units of the axes. The report is keyed as the request's axes are.
  brushes.set({ x: [2, 4], y: [10, 30] })
  assert.deepEqual(heard.splice(0), [[{ x: [2, 4], y: [10, 30] }, false]])
  assert.deepEqual(brushes.regions(), [{ x: 40, y: 40, width: 40, height: 40, zero: { x: 0, y: 100 } }])
  assert.deepEqual([group.dataset.brushed, sliders()], ["true", ["Days and visits brushed x start = day 2", "Days and visits brushed x end = day 4",
    "Days and visits brushed y start = 10", "Days and visits brushed y end = 30"]])
  // The same again tells nobody.
  brushes.set({ x: [2, 4], y: [10, 30] })
  assert.deepEqual(heard, [])
  assert.throws(() => brushes.set({ x: [2, 4] }), /Expected x and y together/)
  assert.throws(() => brushes.set({ z: [1, 2] }), /This chart has no brush on z/)
  assert.throws(() => brushes.set({ x: [20, 30], y: [10, 30] }), /an extent that reaches the chart's x axis/)
  assert.throws(() => brushes.set({ x: [4, 2], y: [10, 30] }), /extent.x as two numbers, the smaller first/)
  assert.throws(() => brushes.set([1, 2]), /what to brush as an object, or null/)
  assert.deepEqual([brushes.brushed(), heard], [{ x: [2, 4], y: [10, 30] }, []])
  // An extent that runs past an axis is brought inside it.
  brushes.set({ x: [-5, 4], y: [10, 80] })
  assert.deepEqual(heard.splice(0), [[{ x: [0, 4], y: [10, 50] }, false]])
  // Each end is a slider. An arrow moves it by the step, and Escape clears the brush.
  const press = (part, key, more = {}) => group.querySelector('[data-brush-part="' + part + '"]')
    .dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }))
  assert.equal(press("x-end", "ArrowRight"), false)
  press("x-start", "Home")
  press("y-start", "PageUp")
  assert.deepEqual(heard.splice(0), [[{ x: [0, 5], y: [10, 50] }, false], [{ x: [0, 5], y: [20, 50] }, false]])
  // A key held with Control is the page's, not the brush's.
  assert.equal(press("x-end", "ArrowRight", { ctrlKey: true }), true)
  press("x-end", "Escape")
  assert.deepEqual([heard.splice(0), brushes.brushed(), brushes.regions(), group.dataset.brushed], [[[null, false]], null, [], "false"])
  // Everything along both axes is no brush at all.
  brushes.set({ x: [1, 2], y: [5, 6] })
  brushes.set({ x: [0, 10], y: [0, 50] })
  assert.deepEqual(heard.splice(0), [[{ x: [1, 2], y: [5, 6] }, false], [null, false]])
  brushes.dispose()
  assert.equal(document.querySelector("[data-chart-brush]"), null)

  // Both ends are finite but their difference cannot be stored in a double.
  const u = 2 ** 1021
  const wide = chartBrushes([{ ground: ground("plot", { x: { domain: [-6 * u, 6 * u], range: [0, 200] } }),
    keys: { x: "x" }, label: "Wide", settings: { x: { step: u } } }], () => {})
  wide.set({ x: [-4 * u, 5 * u] })
  const box = document.querySelector("[data-brush-part=range]")
  for (const [key, a, b] of [["Home", -6, 3], ["End", -3, 6], ["ArrowLeft", -4, 5], ["+", -3, 4], ["-", -4, 5]]) {
    box.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    assert.deepEqual(wide.brushed(), { x: [a * u, b * u] }, key)
    assert.equal(+box.getAttribute("aria-valuemax"), -3 * u + (key === "+" ? 2 * u : 0))
  }
  wide.dispose()

  // Two value axes each have a brush, reported together. One can be set and the other left alone.
  const left = ground("plot", { y: { domain: [0, 50], range: [100, 0] } }), right = ground("right", { y: { domain: [0, 1], range: [100, 0] } })
  const pair = chartBrushes([{ ground: left, keys: { y: "y" }, label: "Visits brushed" }, { ground: right, keys: { y: "y2" }, label: "Rate brushed",
    settings: { y: { extent: [0.2, 0.6] } } }], (brushed, brushing) => heard.push([brushed, brushing]))
  // What a request brushes at first is reported as a reader's brush is.
  assert.deepEqual([pair.size, heard.splice(0)], [2, [[{ y2: [0.2, 0.6] }, false]]])
  pair.set({ y: [10, 20], y2: [0.2, 0.6] })
  pair.set({ y: [10, 20] })
  assert.deepEqual(heard.splice(0), [[{ y: [10, 20], y2: [0.2, 0.6] }, false], [{ y: [10, 20] }, false]])
  const previous = pair.regions()
  const slidersBefore = document.querySelector("#plot").innerHTML
  assert.throws(() => pair.set({ y: [25, 35], y2: [2, 3] }), /an extent that reaches/)
  assert.throws(() => pair.set({ y2: [0.8, 0.2] }), /smaller first/)
  assert.deepEqual([pair.brushed(), pair.regions(), heard], [{ y: [10, 20] }, previous, []])
  assert.equal(document.querySelector("#plot").innerHTML, slidersBefore)
  assert.equal(document.querySelectorAll("[data-chart-brush=y]").length, 2)
  // A brush along one axis is itself a slider, between its two ends.
  assert.deepEqual(Array.from(document.querySelectorAll("#plot [role=slider]"), node => node.dataset.brushPart), ["y-start", "range", "y-end"])
  pair.dispose()
  const named = chartBrushes([{ ground: left, keys: { y: "__proto__" }, label: "Measure" },
    { ground: right, keys: { y: "constructor" }, label: "Rate" }], () => {})
  named.set({ ["__proto__"]: [5, 15] })
  assert.deepEqual(named.brushed(), { ["__proto__"]: [5, 15] })
  named.set({ constructor: [0.1, 0.5] })
  assert.deepEqual(named.brushed(), { constructor: [0.1, 0.5] })
  named.dispose()
  // Two brushes cannot report under one key, and a refused set of brushes leaves nothing behind.
  assert.throws(() => chartBrushes([{ ground: left, keys: { y: "y" }, label: "Visits brushed" }, { ground: right, keys: { y: "y" }, label: "Rate brushed" }],
    () => {}), /Two brushes report as y/)
  assert.throws(() => chartBrushes([{ ground: ground("plot", {}), keys: { x: "x" }, label: "Days brushed" }], () => {}), /no numeric x axis to brush/)
  assert.throws(() => chartBrushes([{ ground: left, keys: { y: "y" }, label: "Visits brushed", settings: { y: { snap: true } } }], () => {}),
    /snap as true with a step, or false/)
  assert.equal(document.querySelector("[data-chart-brush]"), null)
  // The plot is free again for the next brush.
  chartBrushes([{ ground: left, keys: { y: "y" }, label: "Visits brushed" }], () => {}).dispose()
})
