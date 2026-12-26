import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

const [staticHost, feeds] = process.argv.slice(2)
const hostPkg = "@semiotic-experiment/static-host",
  feedPkg = "@semiotic-experiment/chart-feeds"
await withPackedBrowser(
  staticHost,
  async ({ page, browserEngine }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.evaluate(
      async ([hostPkg, feedPkg]) => {
        const host = await import(hostPkg),
          feeds = await import(feedPkg)
        const plot = { width: 240, height: 120 },
          axis = { start: 0, step: 1, bins: 3 }
        const points = [
          { id: "low", x: 0, y: 1 },
          { id: "high", x: 2, y: 4 }
        ]
        const bars = [
          { id: "one", category: "One", value: 4 },
          { id: "two", category: "Two", value: -2 },
          { id: "zero", category: "Zero", value: 0 }
        ]
        const tree = [
          { id: "root" },
          { id: "a", parent: "root", value: 1 },
          { id: "b", parent: "root", value: 3 }
        ]
        const records = [
          { x: 0, y: 0 },
          { x: 1, y: 2 },
          { x: 1, y: 2 }
        ]
        const entries = {
          line: [
            host.mountChart,
            { version: 4, chart: "line", plot, rows: points },
            { id: "later", x: 3, y: 2 }
          ],
          regions: [
            host.mountLine,
            { plot, series: ["West", "East"], seriesField: "region", sort: "x", data: [
              { ...points[0], region: "West" }, { id: "start", x: 0, y: 4, region: "East" },
              { ...points[1], region: "West" }, { id: "end", x: 2, y: 1, region: "East" }
            ] },
            { id: "later", x: 1, y: 3, region: "East" }
          ],
          connected: [
            host.mountConnectedScatterplot,
            { plot, data: points },
            { id: "later", x: 3, y: 2 }
          ],
          bar: [
            host.mountChart,
            { version: 4, chart: "bar", plot, rows: bars },
            { id: "later", category: "New", value: 7 }
          ],
          horizontal: [
            host.mountChart,
            { version: 4, chart: "bar", plot, rows: bars, orientation: "horizontal", sort: "value-asc" },
            { id: "later", category: "New", value: -7 }
          ],
          histogram: [
            feeds.mountHistogram,
            {
              plot,
              x: axis,
              data: records,
              theme: { version: 1, paint: "cascade", colors: { primary: "#bc11af", danger: "#2459ab" } },
              styleRules: [{ when: true, style: { stroke: "var(--semiotic-danger)", strokeWidth: 4 } }]
            },
            { x: 2 }
          ],
          heatmap: [
            feeds.mountHeatmap,
            { plot, x: axis, y: axis, data: records, aggregation: "count" },
            { x: 2, y: 0 }
          ],
          waterfall: [
            feeds.mountWaterfall,
            {
              plot,
              connectors: false,
              data: [
                { id: "one", value: 8 },
                { id: "missing", value: null },
                { id: "two", value: -3 }
              ]
            },
            { id: "later", value: 2 }
          ],
          treemap: [feeds.mountTreemap, { nodes: tree }, { id: "c", parent: "root", value: 2 }]
        }
        // On a fresh page no headless owner has loaded the exported painter.
        for (const kind of ["histogram", "heatmap", "waterfall", "treemap"]) {
          const [mount, request] = entries[kind]
          const overlay = document.createElementNS("http://www.w3.org/2000/svg", "g")
          const chart = await mount(document.querySelector("main"), request, {
            renderer: kind === "heatmap" ? "svg" : "canvas",
            animation: { changes: true },
            onAnimation: frame => feeds.paintAnimationOverlay(overlay, frame)
          })
          await chart.animation.ready
          if (!overlay.querySelector("[data-animation-overlay]")) throw Error(kind + " did not paint its first frame")
          chart.dispose()
        }
        window.openPair = async (kind) => {
          const [mount, request, row] = entries[kind]
          const normal = await mount(document.querySelector("main"), request, { animation: false })
          const ref = await mount(document.querySelector("aside"), request, {
            animation: false,
            renderer: "svg"
          })
          await Promise.all([normal.ready, ref.ready])
          window.focusPair = (id) => [normal.focusMark(id), ref.focusMark(id)]
          window.pushPair = () => Promise.all([normal.push(row), ref.push(row)])
          window.closePair = () => {
            normal.dispose()
            ref.dispose()
          }
          window.toggle = (enabled) =>
            normal.update(kind === "heatmap" ? { showValues: enabled } : { connectors: enabled })
        }
        window.readPixels = () => document.querySelector("main canvas").toDataURL()
      },
      [hostPkg, feedPkg]
    )
    const live = page.locator("main"),
      reference = page.locator("aside")
    for (const kind of ["bar", "horizontal", "line", "regions", "connected", "histogram", "heatmap", "waterfall", "treemap"]) {
      await page.evaluate((kind) => window.openPair(kind), kind)
      await reference.evaluate(el => { el.tabIndex = -1; el.focus() })
      await page.keyboard.press("Tab")
      assert.equal(await reference.locator("svg [data-source-id]:focus").count(), 1, kind + " Tab reaches a drawn mark")
      await page.keyboard.press("Escape")
      if (["bar", "horizontal", "line", "regions", "connected"].includes(kind)) {
        assert.deepEqual(await page.evaluate(() => window.focusPair("absent")), [false, false])
        const id = kind === "bar" || kind === "horizontal" ? "two" : "high"
        assert.deepEqual(await page.evaluate((id) => window.focusPair(id), id), [true, true])
        assert.equal(
          await reference.locator("[data-source-id]:focus").getAttribute("data-source-id"),
          id
        )
        await page.keyboard.press("Escape")
      }
      if (kind === "histogram") {
        const actual = await live.locator("canvas").evaluate((c) => {
          const bytes = c.getContext("2d").getImageData(0, 0, c.width, c.height).data
          const colors = new Set()
          for (let i = 0; i < bytes.length; i += 4)
            if (bytes[i + 3] === 255) colors.add((bytes[i] << 16) + (bytes[i + 1] << 8) + bytes[i + 2])
          return [colors.has(0xbc11af), colors.has(0x2459ab)]
        })
        assert.deepEqual(actual, [true, true], "Canvas paints the resolved cascade fill and stroke")
      }
      if (kind === "waterfall" || kind === "bar" || kind === "horizontal") {
        // In signed ascending order, "two" (-2) and "zero" precede "one" (+4).
        const home = kind === "horizontal" ? /two/i : /one/i
        const next = kind === "horizontal" ? /zero/i : /two/i
        const firstMark = reference.locator('rect[data-source-id="one"]')
        const first = await firstMark.evaluate(mark => {
          const b = mark.getBoundingClientRect(), v = mark.closest("svg").getBoundingClientRect()
          return { x: (b.left + b.width / 2 - v.left) / v.width, y: (b.top + b.height / 2 - v.top) / v.height }
        })
        for (const scope of [live, reference]) {
          const cursor =
            scope === live
              ? scope.locator("canvas").locator('xpath=ancestor::*[@tabindex="0"][1]')
              : firstMark
          await cursor.scrollIntoViewIfNeeded()
          const bounds = scope === live ? await scope.locator("canvas").boundingBox()
            : await firstMark.locator("xpath=ancestor::*[local-name()='svg'][1]").boundingBox()
          const x = Math.round(bounds.x + first.x * bounds.width), y = Math.round(bounds.y + first.y * bounds.height)
          await page.mouse.move(x, y)
          assert.match(await scope.getByRole("tooltip").innerText(), /one/i)
          await cursor.focus()
          await page.keyboard.press("Home")
          await page.keyboard.press("Shift+ArrowRight")
          assert.match(await scope.getByRole("tooltip").innerText(), next)
          // Move the layout under the stationary pointer, as a resize or a popup can do.
          // The keyboard reading must survive the resulting pointerout and pointerover.
          await page.evaluate(async ({ x, y }) => {
            const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
            const cover = document.createElement("div")
            Object.assign(cover.style, {
              position: "fixed", left: (x - 4) + "px", top: (y - 4) + "px",
              width: "8px", height: "8px", background: "silver", zIndex: "9999"
            })
            document.body.append(cover)
            await frame()
            cover.remove()
            await frame()
          }, { x, y })
          assert.match(await scope.getByRole("tooltip").innerText(), next)
          await page.keyboard.press("Shift+ArrowLeft")
          assert.match(await scope.getByRole("tooltip").innerText(), home)
          await page.keyboard.press("Shift+ArrowRight")
          await page.mouse.move(x + 1, y)
          assert.match(await scope.getByRole("tooltip").innerText(), /one/i)
          await page.keyboard.press("Escape")
        }
      }
      for (const pushed of [false, true]) {
        if (pushed) await page.evaluate(() => window.pushPair())
        await live.locator("canvas").scrollIntoViewIfNeeded()
        assert.equal(await live.locator("svg [data-source-id]").count(), 0, kind)
        assert.deepEqual(
          await live.locator("tbody tr").allTextContents(),
          await reference.locator("tbody tr").allTextContents(),
          kind
        )
        await page.mouse.move(0, 0)
        await page.keyboard.press("Escape")
        const screenshot = await live.locator("canvas").screenshot({ scale: "css" })
        const probes = await page.evaluate(async png => {
          const canvas = document.querySelector("main canvas"),
            bounds = canvas.getBoundingClientRect()
          const ctx = canvas.getContext("2d")
          const image = new Image()
          image.src = "data:image/png;base64," + png
          await image.decode()
          const copy = document.createElement("canvas")
          copy.width = image.width
          copy.height = image.height
          const composited = copy.getContext("2d")
          composited.drawImage(image, 0, 0)
          return [...document.querySelectorAll("aside svg [data-source-id]")].flatMap((mark) => {
            const b = mark.getBoundingClientRect(),
              clip = mark.closest("svg").getBoundingClientRect()
            if (!b.width || !b.height) return []
            const fx = ((b.left + b.right) / 2 - clip.left) / clip.width
            const fy = ((b.top + b.bottom) / 2 - clip.top) / clip.height
            const x = Math.min(canvas.width - 1, Math.floor(fx * canvas.width))
            const y = Math.min(canvas.height - 1, Math.floor(fy * canvas.height))
            const pixel = ctx.getImageData(x, y, 1, 1).data
            // An isolated pixel (for example, a zero bar) can blend with the page
            // when resized. Compare color wherever the mark has a solid interior.
            const patch = ctx.getImageData(x - 1, y - 1, 3, 3).data
            const solid = pixel[3] === 255 && patch.every((value, i) => value === pixel[i % 4])
            // Screenshot clipping and the scaled bitmap can round one CSS pixel apart.
            const region = composited.getImageData(Math.floor(fx * image.width) - 1, Math.floor(fy * image.height) - 1, 3, 3).data
            const visible = region.some((_, i) => i % 4 === 0 &&
              [0, 1, 2].every(k => Math.abs(region[i + k] - pixel[k]) <= 12))
            return [
              {
                label: mark.getAttribute("aria-label"),
                id: mark.getAttribute("data-source-id"),
                x: bounds.left + fx * bounds.width,
                y: bounds.top + fy * bounds.height,
                alpha: pixel[3], solid, visible
              }
            ]
          })
        }, screenshot.toString("base64"))
        const solid = probes.filter(p => p.solid)
        assert.ok(solid.length && solid.every(p => p.visible),
          kind + " paints its solid source marks at the SVG locations in the browser screenshot: " + JSON.stringify(solid))
        assert.ok(probes.length, kind)
        for (const p of probes) {
          assert.ok(p.alpha > 0, kind + " has ink at native mark " + p.id)
          await page.mouse.move(p.x, p.y)
          const tip = live.getByRole("tooltip")
          if (!(await tip.isVisible())) {
            const el = await page.evaluate(
              ({ x, y }) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 100),
              p
            )
            assert.fail(kind + " could not pick " + JSON.stringify(p) + " over " + el)
          }
          const name = await tip.innerText()
          if (kind === "regions") assert.match(name, ["low", "high"].includes(p.id) ? /West/ : /East/)
          assert.ok(
            name === p.label || name.startsWith(p.id + " ·"),
            kind + " pointer read " + name + " for " + p.id
          )
        }
        await page.mouse.move(0, 0)
        await live.getByRole("tooltip").waitFor({ state: "hidden" })
        await hoverCanvasReading(live)
        await page.keyboard.press("Escape")
        await live.getByRole("tooltip").waitFor({ state: "hidden" })
        if (!pushed) {
          await page.setViewportSize({ width: 450, height: 740 })
          await live.evaluate((el) => {
            el.style.maxWidth = "210px"
          })
          await page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
          )
        }
      }
      if (["waterfall", "heatmap"].includes(kind)) {
        const [plain, withInk, again] = await page.evaluate(async () => {
          const a = window.readPixels()
          await window.toggle(true)
          const b = window.readPixels()
          await window.toggle(false)
          return [a, b, window.readPixels()]
        })
        assert.ok(plain !== withInk, kind + " optional ink appears")
        assert.ok(plain === again, kind + " optional ink clears")
      }
      await page.evaluate(() => {
        window.closePair()
        document.querySelector("main").style.removeProperty("max-width")
      })
      assert.equal(await live.locator("canvas,table").count(), 0)
      await page.setViewportSize({ width: 1024, height: 900 })
    }
    await page.evaluate(async () => {
      const { mountChart } = await import("@semiotic-experiment/static-host")
      const request = {
        version: 4, chart: "line", plot: { width: 320, height: 160 }, animation: false,
        // A single letter can leave only two fully colored pixels after
        // antialiasing on Linux. Use several glyphs inside the disk.
        axes: { y: { label: "Yield" } },
        theme: { version: 1, marks: { line: { pointRadius: 32 } }, colors: { primary: "#1058c8", text: "#c82051" } },
        rows: [{ id: "high", x: 0, y: 4 }, { id: "low", x: 2, y: 1 }],
        annotations: [
          { id: "range", type: "band", y0: 2, y1: 3, layer: "under", fill: "#f8c" },
          { id: "details", type: "widget", px: 140, py: 70, width: 90, height: 32, content(doc) {
            const button = doc.createElement("button")
            button.textContent = "Inspect point"
            button.onclick = () => { button.dataset.inspected = "true" }
            return button
          } }
        ]
      }
      const chart = mountChart(document.querySelector("main"), request)
      const vector = mountChart(document.querySelector("aside"), request, { renderer: "svg" })
      await Promise.all([chart.ready, vector.ready])
      window.annotationChart = chart
      window.closeLayerPair = () => { chart.dispose(); vector.dispose() }
    })
    // The upper-left disk extends behind the short y-axis label. Both colors
    // must be visible inside the upper half of the disk, in the native paint order.
    const disk = await reference.locator('circle[data-source-id="high"]').evaluate(circle => {
      const graphic = circle.ownerSVGElement.ownerSVGElement.getBoundingClientRect()
      const mark = circle.getBoundingClientRect()
      return { x: (mark.left + mark.width / 2 - graphic.left) / graphic.width,
        y: (mark.top + mark.height / 2 - graphic.top) / graphic.height,
        radius: mark.width / 2 / graphic.width }
    })
    for (const scope of [reference, live]) {
      const shot = await scope.locator('[role="tooltip"]').locator("..").screenshot({ scale: "css" })
      const ink = await page.evaluate(async ({ png, disk }) => {
        const image = new Image()
        image.src = "data:image/png;base64," + png
        await image.decode()
        const canvas = document.createElement("canvas")
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext("2d")
        ctx.drawImage(image, 0, 0)
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data
        let label = 0, mark = 0
        const cx = disk.x * image.width, cy = disk.y * image.height
        for (let i = 0; i < pixels.length; i += 4) {
          const x = i / 4 % image.width + 0.5, y = Math.floor(i / 4 / image.width) + 0.5
          if (y >= cy - 4 || Math.hypot(x - cx, y - cy) > disk.radius * image.width * 0.95) continue
          if (pixels[i] > 150 && pixels[i + 1] < 90 && pixels[i + 2] < 115) label++
          if (pixels[i] < 80 && pixels[i + 2] > 150) mark++
        }
        return { label, mark }
      }, { png: shot.toString("base64"), disk })
      assert.ok(ink.label > 2 && ink.mark > 2, "Axis label remains visible over the edge mark: " + JSON.stringify(ink))
    }
    const button = live.getByRole("button", { name: "Inspect point" })
    await button.click()
    assert.equal(await button.getAttribute("data-inspected"), "true")
    await button.focus()
    await page.evaluate(() => window.annotationChart.push({ id: "next", x: 3, y: 2 }))
    assert.ok(await button.evaluate(el => el === document.activeElement))
    assert.ok(await live.locator("canvas").evaluate(canvas =>
      canvas.previousElementSibling.querySelector('[data-annotation-owner="range"]') &&
      canvas.nextElementSibling.querySelector('[data-annotation-id="details"] button') === document.activeElement))
    await page.evaluate(() => window.closeLayerPair())
    const captured = await page.evaluate(async () => {
      const { mountChart, mountLine } = await import("@semiotic-experiment/static-host")
      const root = document.querySelector("main")
      const rows = [{ id: "a", x: 0, y: 1 }, { id: "b", x: 1, y: 2 }]
      const readings = []
      for (const mount of [mountChart, mountLine]) {
        const seen = new Set()
        const highlight = { type: "highlight", id: "picked", filter(row) { seen.add(row.id); return row.id === "a" } }
        const request = { plot: { width: 320, height: 160 }, annotations: [highlight], animation: false }
        const chart = mount === mountLine ? mountLine(root, { ...request, data: rows })
          : mountChart(root, { ...request, version: 4, chart: "line", rows })
        highlight.filter = () => { throw Error("read mutated annotation") }
        await chart.ready
        const widget = { type: "widget", id: "tip", px: 100, py: 60, width: 80, height: 24,
          content(doc) { return Object.assign(doc.createElement("button"), { textContent: "Original" }) } }
        const updating = chart.update({ annotations: [widget] })
        widget.content = () => { throw Error("read mutated content") }
        await updating
        readings.push([[...seen].sort(), root.querySelector('[data-annotation-id="tip"] button')?.textContent])
        chart.dispose()
      }
      return readings
    })
    assert.deepEqual(captured, [[["a", "b"], "Original"], [["a", "b"], "Original"]])
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") })
    await page.clock.pauseAt(new Date("2030-01-01T00:00:01Z"))
    for (const kind of ["bar", "waterfall"]) {
      await page.evaluate(async (kind) => {
        const opts = { animation: { transition: { durationMs: 400, easing: "linear" }, changes: true } }
        const plot = { width: 240, height: 120 },
          root = document.querySelector("main")
        const rows = [3, 6, 2].map((value, i) => ({ id: "value-" + i, category: "Row " + i, value }))
        const chart =
          kind === "bar"
            ? (await import("@semiotic-experiment/static-host")).mountChart(
                root,
                { chart: "bar", version: 4, plot, data: rows },
                opts
              )
            : await (
                await import("@semiotic-experiment/chart-feeds")
              ).mountWaterfall(root, { plot, data: rows.map(({ id, value }) => ({ id, value })) }, opts)
        await chart.ready
        await chart.animation.ready
        window.motionChart = chart
        window.pushMotion = () =>
          chart.push(
            kind === "bar" ? { id: "arrival", category: "New", value: 12 } : { id: "arrival", value: 12 }
          )
      }, kind)
      await page.clock.runFor(480)
      await page.evaluate(() => window.pushMotion())
      await page.clock.runFor(208)
      const point = await live.evaluate((root) => {
        const sample = window.motionChart.animation.current.marks.find((m) => m.id === "value-1")
        if (!sample) throw Error("Expected an intermediate rectangle")
        const c = root.querySelector("canvas"),
          bounds = c.getBoundingClientRect(),
          v = (root.querySelector('svg[data-layer="marks"]') ?? root.querySelector("svg")).viewBox.baseVal
        const fx = (sample.x + sample.width / 2 - v.x) / v.width,
          fy = (sample.y + sample.height / 2 - v.y) / v.height
        return {
          x: bounds.x + fx * bounds.width,
          y: bounds.y + fy * bounds.height,
          alpha: c
            .getContext("2d")
            .getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data[3]
        }
      })
      assert.ok(point.alpha, kind + " paints the intermediate rectangle")
      await page.mouse.move(point.x, point.y)
      assert.match(await live.getByRole("tooltip").innerText(), /value-1|Row 1/)
      await page.keyboard.press("Escape")
      await page.evaluate(() => window.motionChart.dispose())
    }
    console.log(
      browserEngine +
        " verified default Canvas against explicit SVG for nine mount paths before and after updates and resize"
    )
  },
  hostPkg,
  [{ name: feedPkg, specifier: feedPkg, tarball: feeds }],
  { deviceScaleFactor: 2 }
)
