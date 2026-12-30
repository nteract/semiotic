import assert from "node:assert/strict"

export async function checkNetworkMotion(page, name) {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.mouse.move(0, 0)
  const host = page.locator("main")
  const tip = host.getByRole("tooltip")
  async function position([x, y]) {
    const plot = host.locator("canvas").first()
    await plot.scrollIntoViewIfNeeded()
    const box = await plot.boundingBox()
    return [box.x + x * box.width, box.y + y * box.height]
  }
  async function hover(target, match) {
    const [x, y] = await position(target)
    await page.mouse.move(x, y)
    await tip.waitFor({ timeout: 3000 })
    assert.match(await tip.innerText(), match)
    const box = await tip.boundingBox()
    assert.ok(Math.hypot(Math.max(0, box.x - x, x - box.x - box.width),
      Math.max(0, box.y - y, y - box.y - box.height)) < 48)
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden", timeout: 3000 })
  }
  await page.evaluate(async name => {
    window.feed = await import(name)
    window.host = document.querySelector("main")
    window.host.replaceChildren()
    window.waitTick = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    window.pixels = () => window.host.querySelector("canvas").toDataURL()
    window.flow = { flow: { color: "#ff00ee", opacity: 1, radius: 3, spacing: 18 } }
    window.chartInk = () => {
      const canvas = window.host.querySelector("canvas"), { width, height } = canvas
      const data = canvas.getContext("2d").getImageData(0, 0, width, height).data
      const result = []
      for (let i = 0; i < data.length; i += 4) if (data[i] > 245 && data[i + 1] < 10 && data[i + 2] > 225)
        result.push([(i / 4 % width) / width, Math.floor(i / 4 / width) / height])
      return result
    }
  }, name)
  for (const kind of ["Sankey", "Process", "Chord", "FlowMap", "GeoFrame"]) {
    const result = await page.evaluate(async kind => {
      const data = { nodes: ["Alpha", "Beta", "Gamma"].map(id => ({ id })),
        edges: [{ id: "ab", source: "Alpha", target: "Beta", value: 8 },
          { id: "bc", source: "Beta", target: "Gamma", value: 5 }] }
      const plot = { width: 520, height: 360 }
      const lines = [{ id: "ferry", from: [150, 0], to: [-150, 0], value: 10 }]
      if (kind === "Chord") data.edges.push({ id: "ba", source: "Beta", target: "Alpha", value: 6 })
      if (kind === "Process") data.edges.forEach((edge, i) => Object.assign(edge, { startTime: i * 3, endTime: i * 3 + 2 }))
      const settings = {
        Chord: { data }, Sankey: { data, nodeAlign: "justify", edgeColorBy: "gradient", orientation: "vertical" },
        Process: { data, orientation: "vertical", taper: .75 },
        GeoFrame: { data: { lines } }, FlowMap: { data: lines.map(({ id, from, to }) => ({ id, from, to })) }
      }
      const chart = window.owner = await window.feed["mount" + kind](window.host, { plot, ...settings[kind], animation: window.flow })
      await window.waitTick()
      const first = window.pixels()
      await window.waitTick()
      const ink = window.chartInk()
      const moving = first !== window.pixels()
      if (chart.presentationError) throw chart.presentationError
      const particles = chart.animation.current.particles
      chart.animation.setReducedMotion("reduce")
      await window.waitTick()
      const still = window.pixels(), stationary = chart.animation.current.particles
      await window.waitTick()
      const pieces = chart.snapshot().marks?.filter(m => m.role === "route")
      const summary = { moving, painted: ink.length > 0, count: new Set(particles.map(p => p.id)).size,
        still: still === window.pixels() && stationary.length > 0 && stationary.every(p => p.stationary) && window.chartInk().length > 0,
        seam: !pieces || ink.every(([x, y]) => pieces.some(m =>
          Math.abs(y * plot.height - m.points[0][1]) <= 4 &&
          x * plot.width >= m.points[0][0] - 4 && x * plot.width <= m.points.at(-1)[0] + 4)), table: window.host.querySelector("tbody")?.textContent }
      if (kind !== "GeoFrame") chart.dispose()
      return summary
    }, kind)
    assert.ok(result.moving && result.painted && result.still, kind + " " + JSON.stringify(result))
    assert.equal(result.count, kind === "Chord" ? 3 : 2, kind)
    if (kind === "FlowMap" || kind === "GeoFrame") assert.ok(result.seam, kind + " ink left a projected route")
    else assert.match(result.table, /Alpha/)
  }
  await page.evaluate(async () => {
    window.owner.animation.setReducedMotion("system")
    window.owner.setView({ center: [180, 0], zoom: 1 })
    window.owner.zoomBy(1)
    window.owner.pan(10, 15)
    window.owner.resize({ width: 480, height: 320 })
    window.owner.setProjection("equirectangular")
    await window.waitTick()
  })
  const mid = await page.evaluate(() => {
    const cloud = window.chartInk()
    if (!cloud.length || cloud.some(([, y]) => Math.abs(y - cloud[0][1]) > .04)) throw Error("Detached trail")
    return cloud.sort((a, b) => a[0] - b[0])[Math.floor(cloud.length / 2)]
  })
  await hover(mid, /ferry.*10/i)
  await page.evaluate(() => window.owner.dispose())

  const labels = await page.evaluate(async () => {
    const labels = new Set(), proto = CanvasRenderingContext2D.prototype
    const fill = proto.fillText
    let map
    try {
      proto.fillText = function(text, ...args) {
        labels.add(text)
        return fill.call(this, text, ...args)
      }
      const points = [{ id: "Tokyo", position: [139.7, 35.7] }, { id: "Seattle", position: [-122.3, 47.6] }]
      map = await window.feed.mountFlowMap(window.host, {
        geo: { view: { center: [180, 37], zoom: 2 }, pointLabels: true, context: { points } },
        data: [{ id: "link", source: "Tokyo", target: "Seattle", value: 24 }], animation: window.flow
      })
      labels.clear()
      map.animation.setReducedMotion("reduce")
      await window.waitTick()
      return points.map(p => labels.has(p.id))
    } finally {
      proto.fillText = fill
      map?.dispose()
    }
  })
  assert.deepEqual(labels, [true, true], "A thick route must leave room for the labels at both ends")
  for (const vertical of [false, true]) {
    const samples = await page.evaluate(async vertical => {
      const chart = window.owner = await window.feed.mountProcess(window.host, {
        plot: { width: 500, height: 320 }, orientation: vertical ? "vertical" : "horizontal", taper: .8,
        nodes: [{ id: "A" }, { id: "B" }], edges: [
          { id: "go", source: "A", target: "B", value: 10, startTime: 1, endTime: 3 },
          { id: "back", source: "B", target: "A", value: 10, startTime: 5, endTime: 7 }
        ] })
      const report = chart.snapshot()
      const { inventory } = report.scene ?? report.candidates[report.ranking.selected].scene
      const { left, right, from, to } = inventory.links[0]
      const point = (x, y) => vertical ? [y, x] : [x, y]
      const t = .75, u = t * t * (3 - 2 * t)
      const lane = inventory.lanes[0]
      return { stock: [lane.opening, lane.peak, lane.closing],
        center: point(left + t * (right - left), from + u * (to - from)),
        gap: point((right + inventory.links[1].left) / 2, lane.center), held: point(left / 2, lane.center) }
    }, vertical)
    assert.deepEqual(samples.stock, [10, 10, 10])
    await hover(samples.center, /go.*A → B.*10/)
    await hover(samples.held, /10 held.*Opening 10/)
    await page.mouse.move(...await position(samples.gap))
    assert.equal(await tip.isVisible(), false)
    await page.evaluate(() => window.owner.dispose())
  }
  const orbitPoint = await page.evaluate(async () => {
    const nodes = [{ id: "root" }, { id: "Earth", parent: "root" }, { id: "Moon", parent: "Earth" }]
    const chart = window.owner = await window.feed.mountOrbit(window.host, {
      rotation: { degreesPerSecond: 90 }, nodes, plot: { width: 600, height: 400 } })
    await window.waitTick()
    chart.rotation.setPaused(true)
    const angle = chart.rotation.degrees
    await window.waitTick()
    if (angle <= 0 || angle !== chart.rotation.degrees) throw Error("Rotation pause")
    const earth = chart.semanticScene().table.rows.find(r => r.id === "Earth").shape
    return [earth.x / 600, earth.y / 400]
  })
  await hover(orbitPoint, /Earth/)
  await host.getByRole("button", { name: "Resume rotation" }).click()
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.waitForFunction(() => window.owner.rotation.paused)
  await page.evaluate(async () => {
    const angle = window.owner.rotation.degrees
    await window.waitTick()
    if (angle !== window.owner.rotation.degrees) throw Error("Reduced motion ignored")
    window.owner.dispose()
  })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.evaluate(async () => {
    const data = { nodes: [{ id: "North", x: 100, y: 100 }, { id: "South", x: 300, y: 100 }],
      edges: [{ source: "North", target: "South", value: 15 }] }
    window.owner = await window.feed.mountNetwork(window.host, { data, plot: { width: 400, height: 300 },
      draggable: true, layout: ({ nodes }) => nodes.map(n => n.datum), simulation: { paused: true, iterations: 6 } })
  })
  await hover([.5, 1/3], /North → South.*15/)
  await page.mouse.move(...await position([.25, 1/3]))
  await page.mouse.down()
  await page.mouse.move(...await position([.35, .6]), { steps: 6 })
  await page.mouse.up()
  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    const chart = window.owner, sim = chart.simulation
    if (chart.pins[0]?.id !== "North" || Math.abs(chart.pins[0].y - 180) > 3) throw Error("Drag did not pin")
    const old = window.pixels()
    if (sim.step(3) !== 3 || sim.step(5) !== 6 || window.pixels() === old) throw Error("Iteration cap")
    let refused = false
    try { sim.step(7) } catch { refused = true }
    if (!refused || sim.iteration !== 6) throw Error("Invalid step accepted")
    sim.restart()
  })
  await page.waitForFunction(() => window.owner.simulation.paused, null, { timeout: 3000 })
  await host.getByRole("button", { name: "Restart simulation", exact: true }).click()
  await page.waitForFunction(() => window.owner.simulation.paused, null, { timeout: 3000 })
  await hover([.35, .6], /North/)
  await page.evaluate(async () => {
    const chart = window.owner, sim = chart.simulation
    if (sim.iteration !== 6 || sim.error) throw Error("Failed restart")
    chart.unpin()
    sim.restart()
    chart.dispose()
    await window.waitTick()
    if (sim.iteration || window.host.querySelector("canvas,button")) throw Error("Force leaked")
    let threw = false
    try { sim.restart() } catch { threw = true }
    if (!threw) throw Error("Disposed simulation restarted")
  })
  // Retarget between animation frames, holding time fixed during layout.
  // The first sample must coincide with the last frame actually painted.
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") })
  await page.clock.pauseAt(new Date("2030-01-01T00:00:02Z"))
  for (const kind of ["Tree", "Chord", "Sankey"]) {
    await page.evaluate(async kind => {
      const plot = { width: 600, height: 400 }
      const data = variant => kind === "Tree"
        ? [{ id: "root" }, ...(variant ? ["C", "B", "A"] : ["A", "B", "C"]).map(id => ({ id, parent: "root" }))]
        : { nodes: ["A", "B", "C"].map(id => ({ id })), edges: [
          { id: "ab", source: "A", target: "B", value: variant ? 2 : 8 },
          { id: "ac", source: "A", target: "C", value: variant ? 4 : 3 },
          ...(kind === "Chord" ? [{ id: "bc", source: "B", target: "C", value: 4 },
            { id: "ca", source: "C", target: "A", value: 1 }] : [])
        ] }
      const chart = await window.feed["mount" + kind](window.host, { plot, data: data(false),
        ...(kind === "Tree" && { edgeStyle: "curve" }), animation: { transition: { durationMs: 420, enter: "none" } } })
      const point = () => {
        const rows = chart.semanticScene().table.rows
        const { x, y, width = 0, height = 0 } = rows.find(r => r.id === (kind === "Sankey" ? "link:ab" : "A")).shape
        return [x + width / 2, y + height / 2]
      }
      window.transitionTest = { chart, point, data }
    }, kind)
    await page.clock.runFor(500)
    const read = () => page.evaluate(() => window.transitionTest.point())
    const change = next => page.evaluate(async next => {
      const { chart, data } = window.transitionTest
      await chart.reset(data(next))
    }, next)
    const start = await read()
    await change(true)
    await page.clock.runFor(80)
    const first = await read()
    await page.clock.runFor(80)
    const before = await read()
    await change(false)
    const after = await read()
    await page.clock.runFor(500)
    const end = await read()
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
    assert.ok(dist(first, start) > .1 && dist(first, before) > .1, kind + " should interpolate")
    assert.ok(dist(start, end) < .01 && dist(before, after) < .01,
      "Interrupting " + kind + " jumped " + JSON.stringify({ start, first, before, after, end }))
    await page.evaluate(() => { window.transitionTest.chart.dispose(); delete window.transitionTest })
  }
  await page.clock.resume()
  console.log("Verified mounted flow, seam-safe trails, process picking, orbit and force controls")
}
