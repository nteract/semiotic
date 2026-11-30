const { runtime, container, options, example, mountScatter } = window.benchmark
let { chart } = window.benchmark
const paint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
function check(value, message) {
  if (!value) throw new Error(message)
}

function request(count) {
  return {
    version: 2,
    capacity: count,
    plot: { width: 480, height: 240 },
    commands: [
      {
        op: "replace",
        expectedRevision: 0,
        rows: Array.from({ length: count }, (_, id) => ({ id, x: id, y: (id * 71) % 997 }))
      }
    ]
  }
}

window.workload = {
  async stream(count) {
    chart.dispose()
    chart = mountScatter(container, runtime, request(count), options)
    await paint()
    const plot = container.querySelector("[data-scatter-plot]")
    plot.focus()
    const values = []
    for (let i = 0; i < 20; i++) {
      const revision = chart.committedRevision
      const appendStart = performance.now()
      const appended = chart.dispatch({
        op: "append",
        expectedRevision: revision,
        row: { id: count + i, x: count + i, y: i }
      })
      check(appended.revision === revision + 1, "stream append")
      await paint()
      const start = performance.now()
      plot.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
      await paint()
      values.push({ appendPaintMs: start - appendStart, interactionMs: performance.now() - start })
      const scene = chart.snapshot()
      check(
        scene.marks.length === count && scene.selected !== null && chart.presentedRevision === revision + 2,
        "keyboard selection during streaming"
      )
    }
    chart.dispose()
    return values
  },
  engine(count) {
    const owner = runtime.createOwner(request(count))
    const samples = []
    for (let i = 0; i < 20; i++) {
      const id = count + i
      const start = performance.now()
      const receipt = owner.dispatch({ op: "append", expectedRevision: i + 1, row: { id, x: id, y: i } })
      const committed = performance.now()
      const scene = owner.scene()
      const prepared = performance.now()
      check(
        receipt.revision === i + 2 &&
          scene.sourceRevision === receipt.revision &&
          scene.rows.length === count &&
          scene.marks.length === count &&
          scene.rows.at(-1).id === id,
        "engine snapshot"
      )
      samples.push({ commitMs: committed - start, sceneMs: prepared - committed })
    }
    owner.dispose()
    return samples
  },
  dispose() {
    chart.dispose()
  },
  beginStream() {
    chart = mountScatter(container, runtime, request(128), options)
  },
  ingest(n) {
    for (let i = 0; i < n; i++) {
      const revision = chart.committedRevision
      const id = 127 + revision
      const receipt = chart.dispatch({
        op: "append",
        expectedRevision: revision,
        row: { id, x: id, y: id % 997 }
      })
      check(receipt.revision === revision + 1, "bounded ingestion receipt")
    }
    const scene = chart.snapshot()
    check(
      scene.rows.length === 128 && scene.rows.at(-1).id === scene.sourceRevision + 126,
      "bounded ingestion window"
    )
  },
  cycle(n) {
    for (let i = 0; i < n; i++) {
      const transient = mountScatter(container, runtime, example, options)
      const receipt = transient.dispatch({
        op: "select",
        id: null,
        expectedRevision: transient.committedRevision
      })
      check(receipt.revision === 6, "lifecycle selection")
      transient.dispose()
    }
    check(container.childElementCount === 0, "retained chart DOM")
  }
}
