// The parts of the host core that touch a document, on jsdom. Placement and
// real pointer events are exercised in a browser by the host checks; these
// tests pin the behaviour every host shares.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { test } from "node:test"
import { HostError } from "../dist/core/errors.js"
import { navigationIntent, rovingMarks } from "../dist/core/keyboard.js"
import { keyedTable, TABLE_PAGE_SIZE } from "../dist/core/keyed-table.js"
import { retainSeries, seriesLegend } from "../dist/core/series.js"
import { statusRegion } from "../dist/core/status.js"
import { admitSvg } from "../dist/core/svg-admission.js"
import { beside } from "../dist/core/beside.js"
import { chartObservations } from "../dist/core/observations.js"
import { createTooltip } from "../dist/core/tooltip.js"

const { JSDOM } = createRequire(import.meta.url)("jsdom")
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
