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

// The mark clip keeps the plot's coordinates and grows by `bleed` on every
// side, so a mark centred on a domain extreme is whole and one beyond the
// domain is still cut off.
function checkMarkLayer(layer, plot, bleed) {
  assert.equal(attr(layer, "overflow"), "hidden")
  assert.ok(Number.isFinite(bleed) && bleed >= 0)
  if (bleed === 0) assert.ok(!layer.hasAttribute("x") && !layer.hasAttribute("y"))
  else assert.deepEqual([coord(layer, "x"), coord(layer, "y")], [-bleed, -bleed])
  assert.deepEqual(dimensions(layer), [plot.width + 2 * bleed, plot.height + 2 * bleed])
  assert.deepEqual(viewBox(layer), [bleed === 0 ? 0 : -bleed, bleed === 0 ? 0 : -bleed, plot.width + 2 * bleed, plot.height + 2 * bleed])
}

// How far a mark's ink reaches beyond its geometry: a point's radius, half a
// line's width, half an outline.
function overhang(mark) {
  const stroked = mark.hasAttribute("stroke") && mark.getAttribute("stroke") !== "none"
  const half = stroked ? (mark.hasAttribute("stroke-width") ? coord(mark, "stroke-width") : 1) / 2 : 0
  return mark.localName === "circle" ? coord(mark, "r") + half : half
}

// Cascade paint wraps a color in the custom properties that may override it.
const concrete = paint => paint.startsWith("var(") ? /(#[0-9a-f]{3,8})\)+$/i.exec(paint)?.[1] : paint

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
  const sizeNote = chart.size ? ` Point ${chart.size.scale} encodes ${chart.size.label}.` : ""
  assert.equal(first(root, "desc").textContent, `${evidence.drawn} of ${evidence.retained} records plotted. ${evidence.omitted} omitted.${sizeNote}`)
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
  // A selected point's stroke is the widest ink a point can have.
  const selectionWidth = chart.sizes?.selectionWidth ?? chart.theme?.selection.strokeWidth ?? 2
  assert.equal(chart.markBleed, (chart.size?.range[1] ?? legend.radius) + selectionWidth / 2)
  checkMarkLayer(marks, plot, chart.markBleed)
  assert.equal(concrete(attr(marks, "fill")), legend.fill)
  const points = Array.from(marks.children)
  assert.equal(points.length, evidence.drawn)
  assert.equal(points.length, scene.marks.length)
  const names = new Map(scene.sourceMap)
  const readings = new Map(scene.rows.map(row => [row.id, row]))
  for (const [i, point] of points.entries()) {
    const [id, x, y] = scene.marks[i]
    assert.equal(integer(point, "data-record-id"), id)
    assert.ok(names.has(id))
    assert.equal(attr(point, "data-source-id"), String(names.get(id)))
    const row = readings.get(id)
    const radius = chart.size ? row.radius : legend.radius
    assert.equal(point.namespaceURI, SVG)
    if (row.vertices) {
      assert.equal(point.localName, "path")
      assert.deepEqual(attr(point, "transform").slice(10, -1).split(" ").map(number), [x, y])
      assert.equal(attr(point, "stroke-linejoin"), "round")
      const d = attr(point, "d")
      assert.ok(d.startsWith("M") && d.endsWith("Z"))
      assert.deepEqual(d.slice(1, -1).split("L").map(pair => pair.split(" ").map(number)),
        row.vertices.map(pair => pair.map(n => n * radius)))
    } else {
      assert.equal(point.localName, "circle")
      assert.deepEqual([coord(point, "cx"), coord(point, "cy")], [x, y])
      assert.equal(coord(point, "r"), radius)
    }
    if (chart.size) {
      assert.equal(coord(point, "data-size"), row.size)
      assert.equal(integer(point, "data-coincident"), row.coincident)
    }
    assert.ok(legend.radius > 0)
    assert.equal(point.getAttribute("data-selected") === "true", id === chart.selected)
    if (id === chart.selected) {
      assert.ok(attr(point, "stroke"))
      assert.equal(coord(point, "stroke-width"), selectionWidth)
    }
  }
  assert.deepEqual(children(labels, "text").map(n => n.textContent), [chart.title, chart.axes.y.label, chart.axes.x.label])
  assert.deepEqual(children(key, "text").map(node => node.textContent),
    chart.size ? [legend.label, chart.size.scale + " by " + chart.size.label] : [legend.label])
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
  assert.ok(all.every(node => !["script", "foreignObject", "style", "pattern", "defs"].includes(node.localName)))
  // A themed chart is still self-contained: no document-global id and no URL paint.
  assert.ok(all.every(node => !node.hasAttribute("id")) && !source.includes("url("))
  const layer = Array.from(root.getElementsByTagNameNS(SVG, "svg")).find(n => n.getAttribute("data-layer") === "marks")
  assert.ok(layer, "expected marks layer")
  const marks = Array.from(layer.children).filter(node => node.hasAttribute("data-source-id"))
  checkMarkLayer(layer, scene.plot, Math.max(0, ...[...marks, ...children(layer, "path")].map(overhang)))
  assert.deepEqual(marks.map(n => attr(n, "data-source-id")), scene.navigation)
  assert.ok(marks.every(n => attr(n, "tabindex") === "0"))
  const readings = new Map(scene.rows.map((row, i) => [row.id, [row.series, row.id, scene.displayCells?.[i]]]))
  for (const mark of marks) {
    assert.equal(attr(mark, "role"), "graphics-symbol img")
    // A mark that is not settled says so in its name, not by its look alone.
    const state = mark.getAttribute("data-state")
    assert.ok(state === null || state === "pending" || state === "projected")
    const [series, id, cells] = readings.get(attr(mark, "data-source-id"))
    assert.equal(attr(mark, "aria-label"), [series, id, state, ...(cells ?? [])].filter(v => v != null).join(", "))
  }
  // A texture is decoration over the one mark it follows, clipped to its box.
  const box = node => ["x", "y", "width", "height"].map(key => coord(node, key))
  for (const texture of children(layer, "svg")) {
    assert.equal(attr(texture, "data-layer"), "texture")
    assert.deepEqual(["aria-hidden", "pointer-events", "overflow"].map(key => attr(texture, key)), ["true", "none", "hidden"])
    assert.ok(texture.previousElementSibling?.hasAttribute("data-source-id"))
    assert.deepEqual(box(texture), box(texture.previousElementSibling))
    assert.equal(texture.querySelector("[data-source-id], [tabindex]"), null)
  }
  if (scene.chart === "line") {
    const points = scene.segments.flat()
    assert.equal(marks.length, points.length)
    for (const [i, mark] of marks.entries()) {
      assert.equal(mark.localName, "circle")
      assert.deepEqual([coord(mark, "cx"), coord(mark, "cy")], [points[i].x, points[i].y])
    }
    const paths = children(layer, "path").filter(path => attr(path, "data-layer") === "line")
    const areas = children(layer, "path").filter(path => attr(path, "data-layer") === "area")
    assert.equal(paths.length + areas.length, children(layer, "path").length)
    assert.equal(areas.length, scene.areaSegments?.length ?? 0)
    for (const [i, area] of areas.entries()) {
      const segment = scene.segments[scene.areaSegments[i]]
      const [,base,left] = /V([^H]+)H([^Z]+)Z$/.exec(attr(area, "d"))
      assert.deepEqual([number(base), number(left)], [scene.baseline, segment[0].x])
    }
    // Style rules can change a line's stroke partway; `lineRuns` names each stroked run.
    const runs = scene.lineRuns
      ? scene.lineRuns.map(([segment, first, last]) => scene.segments[segment].slice(first, last + 1))
      : scene.segments.filter(run => run.length > 1)
    assert.equal(paths.length, runs.length)
    for (const [i, path] of paths.entries()) {
      const d = attr(path, "d")
      const commands = [...d.matchAll(/([MLHVC])([^MLHVC]+)/g)]
      assert.equal(commands.map(m => m[0]).join(""), d)
      const expected = runs[i].flatMap(({ x, y }, j, points) => {
        const spline = points[j].spline
        if (spline) {
          const [, , u, v] = spline
          const basis = scene.curve === "basis"
          const segment = scene.lineRuns ? scene.segments[scene.lineRuns[i][0]] : points
          if (!j) return basis && points[j] === segment[0] ? [["M", x, y], ["L", u, v]] : [["M", u, v]]
          const cubic = ["C", ...points[j - 1].spline.slice(4), ...spline.slice(0, 4)]
          return basis && points[j] === segment.at(-1) ? [cubic, ["L", x, y]] : [cubic]
        }
        if (!j) return [["M", x, y]]
        if (scene.curve === "stepBefore") return [["V", y], ["H", x]]
        if (scene.curve === "stepAfter") return [["H", x], ["V", y]]
        if (scene.curve === "step") return [["H", (points[j - 1].x + x) / 2], ["V", y], ["H", x]]
        return [["L", x, y]]
      })
      assert.deepEqual(commands.map(m => [m[1], ...numbers(m[2])]), expected)
    }
  } else {
    assert.equal(marks.length, scene.bars.length)
    for (const [i, mark] of marks.entries()) {
      const bar = scene.bars[i]
      assert.equal(mark.localName, "rect")
      const [across, along] = scene.orientation === "horizontal" ? [["y", "height"], ["x", "width"]] : [["x", "width"], ["y", "height"]]
      for (const key of across) assert.equal(coord(mark, key), bar[key])
      if (bar.value === 0) {
        const [start, size] = along.map(key => coord(mark, key))
        assert.equal(attr(mark, "data-value"), "0")
        assert.equal(bar[along[1]], 0)
        assert.ok(size > 0 && size <= 1 && start <= scene.baseline && scene.baseline <= start + size)
      } else {
        for (const key of along) assert.equal(coord(mark, key), bar[key])
      }
    }
  }
  for (const axis of ["x", "y"]) {
    const labels = all.filter(node => node.getAttribute("data-axis") === axis).map(node => first(node, "text").textContent)
    assert.deepEqual(labels, scene.ticks[axis].map(tick => tick.label))
  }
}
