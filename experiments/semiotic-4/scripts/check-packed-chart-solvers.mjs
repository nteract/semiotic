import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
const name = "@semiotic-experiment/chart-feeds"
const specifier = name + "/solvers"
await withPackedBrowser(tarball, async ({ page, consumer, wasmRequests }) => {
  await writeFile(join(consumer, "consumer.mts"), `
    import { loadChartSolvers, type SolverRequest } from "@semiotic-experiment/chart-feeds/solvers"
    const request: SolverRequest = { chart: "bubble", plot: { width: 200, height: 100 },
      data: { rows: [{ id: "A", x: 1, y: 2, size: 4 }] } }
    const engine = await loadChartSolvers()
    const scene = engine.solve(request)
    for (const mark of scene.marks) if (mark.shape === "point") console.log(mark.radius)
    // @ts-expect-error bubble rows require their size measure
    engine.solve({ chart: "bubble", plot: request.plot, data: { rows: [{ id: "B", x: 1, y: 1 }] } })
    engine.dispose()
  `)
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
  execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer })
  const result = await page.evaluate(async specifier => {
    const { loadChartSolvers } = await import(specifier)
    const engine = await loadChartSolvers()
    const request = { chart: "bubble", plot: { width: 240, height: 160 },
      data: { rows: [{ id: "A", x: 1, y: 3, size: 1 }, { id: "B", x: 3, y: 1, size: 4 }] } }
    let refusal, disposed
    try { engine.solve({ ...request, data: { rows: [{ id: "A", x: 1, y: 3, size: -1 }] } }) }
    catch (error) { refusal = error.message }
    const scene = engine.solve(request)
    engine.dispose()
    try { engine.solve(request) } catch (error) { disposed = error.message }
    return { marks: scene.marks.map(m => [m.key[0], m.radius]), refusal, disposed }
  }, specifier)
  assert.deepEqual(result, { marks: [["A", 6], ["B", 12]], refusal: "negative bubble size", disposed: "Chart is disposed" })
  assert.deepEqual(wasmRequests.map(r => r.file.split("/").pop()), ["chart-solvers.wasm"])
}, name, [{ name, specifier, tarball }])
