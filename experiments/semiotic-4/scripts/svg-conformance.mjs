import assert from "node:assert/strict"
import { createRequire } from "node:module"

const { JSDOM } = createRequire(import.meta.url)("jsdom")
const SVG = "http://www.w3.org/2000/svg"
const { DOMParser } = new JSDOM("").window
const parser = new DOMParser()

function parseSvg(source) {
  const doc = parser.parseFromString(source, "image/svg+xml")
  const root = doc.documentElement
  assert.equal(root.namespaceURI, SVG, root.textContent.slice(0, 250))
  assert.equal(root.localName, "svg")
  return root
}

function children(node, tag) {
  return Array.from(node.children).filter(child => child.namespaceURI === SVG && child.localName === tag)
}

function first(node, tag) {
  const child = children(node, tag)[0]
  assert.ok(child, `expected <${tag}> in <${node.localName}>`)
  return child
}

function attr(node, key) {
  assert.ok(node.hasAttribute(key), `expected ${key} on <${node.localName}>`)
  return node.getAttribute(key)
}

function number(value) {
  assert.match(value, /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/)
  const n = Number(value)
  assert.ok(Number.isFinite(n), `expected finite coordinate, received ${value}`)
  return n === 0 ? 0 : n
}

function integer(node, key) {
  const value = attr(node, key)
  assert.match(value, /^[+-]?\d+$/)
  const n = Number(value)
  assert.ok(Number.isSafeInteger(n))
  return n
}

const coord = (node, key) => number(attr(node, key))
const numbers = value => value.trim().split(/\s+/).map(number)
const viewBox = node => numbers(attr(node, "viewBox"))
const dimensions = node => [coord(node, "width"), coord(node, "height")]
const translation = node => {
  const match = /^translate\(([^ ]+) ([^ ]+)\)$/.exec(attr(node, "transform"))
  assert.ok(match)
  return [number(match[1]), number(match[2])]
}

export function readScatterSvg(source) {
  const root = parseSvg(source)
  const marks = Array.from(root.getElementsByTagNameNS(SVG, "circle"), point => {
    assert.ok(coord(point, "r") > 0)
    return [integer(point, "data-record-id"), coord(point, "cx"), coord(point, "cy")]
  })
  return {
    role: attr(root, "role"),
    viewBox: viewBox(root),
    revision: integer(root, "data-source-revision"),
    title: first(root, "title").textContent,
    description: first(root, "desc").textContent,
    marks
  }
}

export function checkChartSvg(source, scene) {
  const root = parseSvg(source)
  const chart = scene.presentation
  const { viewport, plotRect: plot, evidence, legend } = chart
  assert.equal(attr(root, "role"), "img")
  assert.equal(integer(root, "data-source-revision"), scene.sourceRevision)
  assert.equal(first(root, "title").textContent, chart.title)
  assert.equal(first(root, "desc").textContent, `${evidence.drawn} of ${evidence.retained} records plotted. ${evidence.omitted} omitted.`)
  assert.deepEqual(viewBox(root), [0, 0, viewport.width, viewport.height])
  assert.deepEqual(dimensions(root), [viewport.width, viewport.height])
  const group = first(root, "g")
  assert.deepEqual(translation(group), [plot.x, plot.y])
  assert.deepEqual(Array.from(group.children, node => attr(node, "data-layer")), chart.layers)
  const [axes, marks, labels, key] = group.children
  for (const axis of ["x", "y"]) {
    const ticks = chart.axes[axis].ticks
    const nodes = children(axes, "g").filter(g => g.getAttribute("data-axis") === axis)
    assert.equal(nodes.length, ticks.length)
    for (const [i, node] of nodes.entries()) {
      first(node, "path")
      assert.equal(first(node, "text").textContent, ticks[i].label)
      const expected = axis === "x" ? [ticks[i].pixel, plot.height] : [0, ticks[i].pixel]
      assert.ok(expected.every(Number.isFinite))
      assert.deepEqual(translation(node), expected)
    }
  }
  assert.equal(chart.markClip, "plotRect")
  assert.equal(marks.namespaceURI, SVG)
  assert.equal(marks.localName, "svg")
  assert.equal(attr(marks, "overflow"), "hidden")
  assert.deepEqual(dimensions(marks), [plot.width, plot.height])
  assert.deepEqual(viewBox(marks), [0, 0, plot.width, plot.height])
  assert.equal(attr(marks, "fill"), legend.fill)
  const circles = children(marks, "circle")
  assert.equal(circles.length, evidence.drawn)
  assert.equal(circles.length, scene.marks.length)
  const names = new Map(scene.sourceMap)
  for (const [i, point] of circles.entries()) {
    const [id, x, y] = scene.marks[i]
    assert.equal(integer(point, "data-record-id"), id)
    assert.ok(names.has(id))
    assert.equal(attr(point, "data-source-id"), String(names.get(id)))
    assert.deepEqual([coord(point, "cx"), coord(point, "cy")], [x, y])
    assert.equal(coord(point, "r"), legend.radius)
    assert.ok(legend.radius > 0)
    assert.equal(point.getAttribute("data-selected") === "true", id === chart.selected)
    if (id === chart.selected) {
      assert.ok(attr(point, "stroke"))
      assert.ok(coord(point, "stroke-width") > 0)
    }
  }
  assert.deepEqual(children(labels, "text").map(n => n.textContent), [chart.title, chart.axes.y.label, chart.axes.x.label])
  assert.equal(first(key, "text").textContent, legend.label)
  const symbol = first(key, "circle")
  assert.equal(attr(symbol, "fill"), attr(marks, "fill"))
  assert.equal(coord(symbol, "r"), legend.radius)
}

export function checkStaticSvg(source, scene) {
  const root = parseSvg(source)
  assert.equal(first(root, "title").textContent, scene.labels.title)
  assert.ok(first(root, "desc").textContent.startsWith(`${scene.navigation.length} of ${scene.rows.length} records plotted.`))
  assert.deepEqual(viewBox(root), [0, 0, scene.viewport.width, scene.viewport.height])
  const all = [root, ...root.getElementsByTagName("*")]
  assert.ok(all.every(node => !["script", "foreignObject"].includes(node.localName)))
  const layer = Array.from(root.getElementsByTagNameNS(SVG, "svg")).find(n => n.getAttribute("data-layer") === "marks")
  assert.ok(layer, "expected marks layer")
  assert.equal(attr(layer, "overflow"), "hidden")
  assert.deepEqual(dimensions(layer), [scene.plot.width, scene.plot.height])
  const marks = Array.from(layer.children).filter(node => node.hasAttribute("data-source-id"))
  assert.deepEqual(marks.map(n => attr(n, "data-source-id")), scene.navigation)
  assert.ok(marks.every(n => attr(n, "tabindex") === "0"))
  assert.ok(marks.every(n => attr(n, "role") === "graphics-symbol img" && attr(n, "aria-label") === attr(n, "data-source-id")))
  if (scene.chart === "line") {
    const points = scene.segments.flat()
    assert.equal(marks.length, points.length)
    for (const [i, mark] of marks.entries()) {
      assert.equal(mark.localName, "circle")
      assert.deepEqual([coord(mark, "cx"), coord(mark, "cy")], [points[i].x, points[i].y])
    }
    const paths = children(layer, "path")
    const runs = scene.segments.filter(run => run.length > 1)
    assert.equal(paths.length, runs.length)
    for (const [i, path] of paths.entries()) {
      const d = attr(path, "d")
      const commands = [...d.matchAll(/([ML])([^ML]+)/g)]
      assert.equal(commands.map(m => m[0]).join(""), d)
      assert.deepEqual(commands.map(m => m[1]), runs[i].map((_, j) => j === 0 ? "M" : "L"))
      assert.deepEqual(commands.map(m => numbers(m[2])), runs[i].map(p => [p.x, p.y]))
    }
  } else {
    assert.equal(marks.length, scene.bars.length)
    for (const [i, mark] of marks.entries()) {
      const bar = scene.bars[i]
      assert.equal(mark.localName, "rect")
      assert.deepEqual([coord(mark, "x"), coord(mark, "width")], [bar.x, bar.width])
      const height = coord(mark, "height")
      const y = coord(mark, "y")
      if (bar.value === 0) {
        assert.equal(attr(mark, "data-value"), "0")
        assert.ok(height > 0 && height <= 1 && y <= scene.baseline && scene.baseline <= y + height)
      } else {
        assert.deepEqual([y, height], [bar.y, bar.height])
      }
    }
  }
  for (const axis of ["x", "y"]) {
    const labels = all.filter(node => node.getAttribute("data-axis") === axis).map(node => first(node, "text").textContent)
    assert.deepEqual(labels, scene.ticks[axis].map(tick => tick.label))
  }
}
