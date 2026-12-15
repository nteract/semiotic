import assert from "node:assert/strict"

// The same installed consumer works for synchronous feeds and async hosts.
export async function checkMountedLayout(page, handle, kind) {
  const result = await page.evaluate(async handle => {
    const reader = window.layoutReader ??= await (await import("@semiotic-experiment/static-host")).loadInteraction()
    const owner = window[handle]
    const before = await reader.captureLayout(owner, { pageSize: 2 })
    const after = await reader.captureLayout(owner)
    const change = reader.layoutStability(before, after)
    const scene = reader.layoutMotion([{ layout: before, atMs: 0 }, { layout: after, atMs: 1000 }])
    if (scene.visible.length || scene.missing.length || scene.readings.length !== before.plotted ||
        scene.readings.some(r => r.status !== "stationary" || r.speed !== 0))
      throw Error("Unchanged marks acquired spurious motion")
    return [before.plotted > 0, change.matched === before.plotted, change.unchanged === before.plotted,
      change.totalDisplacement, change.totalAreaChange, change.entered, change.exited, change.reset, change.plotChanged]
  }, handle)
  assert.deepEqual(result, [true, true, true, 0, 0, 0, 0, false, false], kind + " has stable paged geometry")
}
