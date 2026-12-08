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
            { version: 3, chart: "line", plot, rows: points },
            { id: "later", x: 3, y: 2 }
          ],
          connected: [
            host.mountConnectedScatterplot,
            { plot, data: points },
            { id: "later", x: 3, y: 2 }
          ],
          bar: [
            host.mountChart,
            { version: 3, chart: "bar", plot, rows: bars },
            { id: "later", category: "New", value: 7 }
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
            kind === "heatmap" ? normal.setShowValues(enabled) : normal.setConnectors(enabled)
        }
        window.readPixels = () => document.querySelector("main canvas").toDataURL()
      },
      [hostPkg, feedPkg]
    )
    const live = page.locator("main"),
      reference = page.locator("aside")
    for (const kind of ["bar", "line", "connected", "histogram", "heatmap", "waterfall", "treemap"]) {
      await page.evaluate((kind) => openPair(kind), kind)
      if (["bar", "line", "connected"].includes(kind)) {
        assert.deepEqual(await page.evaluate(() => focusPair("absent")), [false, false])
        const id = kind === "bar" ? "two" : "high"
        assert.deepEqual(await page.evaluate((id) => focusPair(id), id), [true, true])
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
      if (kind === "waterfall" || kind === "bar") {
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
          assert.match(await scope.getByRole("tooltip").innerText(), /two/i)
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
          assert.match(await scope.getByRole("tooltip").innerText(), /two/i)
          await page.keyboard.press("Shift+ArrowLeft")
          assert.match(await scope.getByRole("tooltip").innerText(), /one/i)
          await page.keyboard.press("Shift+ArrowRight")
          await page.mouse.move(x + 1, y)
          assert.match(await scope.getByRole("tooltip").innerText(), /one/i)
          await page.keyboard.press("Escape")
        }
      }
      for (const pushed of [false, true]) {
        if (pushed) await page.evaluate(() => pushPair())
        await live.locator("canvas").scrollIntoViewIfNeeded()
        assert.equal(await live.locator("svg [data-source-id]").count(), 0, kind)
        assert.deepEqual(
          await live.locator("tbody tr").allTextContents(),
          await reference.locator("tbody tr").allTextContents(),
          kind
        )
        const probes = await page.evaluate(() => {
          const canvas = document.querySelector("main canvas"),
            bounds = canvas.getBoundingClientRect()
          const ctx = canvas.getContext("2d")
          return [...document.querySelectorAll("aside svg [data-source-id]")].flatMap((mark) => {
            const b = mark.getBoundingClientRect(),
              clip = mark.closest("svg").getBoundingClientRect()
            if (!b.width || !b.height) return []
            const fx = ((b.left + b.right) / 2 - clip.left) / clip.width
            const fy = ((b.top + b.bottom) / 2 - clip.top) / clip.height
            return [
              {
                label: mark.getAttribute("aria-label"),
                id: mark.getAttribute("data-source-id"),
                x: bounds.left + fx * bounds.width,
                y: bounds.top + fy * bounds.height,
                alpha: ctx.getImageData(
                  Math.min(canvas.width - 1, Math.floor(fx * canvas.width)),
                  Math.min(canvas.height - 1, Math.floor(fy * canvas.height)),
                  1,
                  1
                ).data[3]
              }
            ]
          })
        })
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
        const [plain, withInk, again] = await page.evaluate(() => {
          const a = readPixels()
          toggle(true)
          const b = readPixels()
          toggle(false)
          return [a, b, readPixels()]
        })
        assert.ok(plain !== withInk, kind + " optional ink appears")
        assert.ok(plain === again, kind + " optional ink clears")
      }
      await page.evaluate(() => {
        closePair()
        document.querySelector("main").style.removeProperty("max-width")
      })
      assert.equal(await live.locator("canvas,table").count(), 0)
      await page.setViewportSize({ width: 1024, height: 900 })
    }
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
                { chart: "bar", version: 3, plot, data: rows },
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
      await page.evaluate(() => pushMotion())
      await page.clock.runFor(208)
      const point = await live.evaluate((root) => {
        const sample = motionChart.animation.current.marks.find((m) => m.id === "value-1")
        if (!sample) throw Error("Expected an intermediate rectangle")
        const c = root.querySelector("canvas"),
          bounds = c.getBoundingClientRect(),
          v = c.closest("svg").viewBox.baseVal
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
      await page.evaluate(() => motionChart.dispose())
    }
    console.log(
      browserEngine +
        " verified default Canvas against explicit SVG for seven mount paths before and after updates and resize"
    )
  },
  hostPkg,
  [{ name: feedPkg, specifier: feedPkg, tarball: feeds }],
  { deviceScaleFactor: 2 }
)
