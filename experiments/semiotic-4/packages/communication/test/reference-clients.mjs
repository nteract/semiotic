import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { isAbsolute, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chartFromArrow, suggestChartViews, translateChart } from "../interop.mjs"

const [peerDirectory, binary] = process.argv.slice(2)
if (!peerDirectory || !binary || !isAbsolute(binary)) throw Error("Supply a directory containing the test peer libraries and the absolute semiotic4-static executable path")
const peers = createRequire(resolve(peerDirectory, "package.json"))
const { compile } = await import(pathToFileURL(peers.resolve("vega-lite")))
const vega = await import(pathToFileURL(peers.resolve("vega")))
const { tableFromArrays } = peers("apache-arrow")
const plot = { width: 120, height: 80 }

function native(input) {
  return JSON.parse(execFileSync(binary, ["scene"], { input: JSON.stringify(input), encoding: "utf8" }))
}
for (const input of [
  { version: 3, chart: "line", plot, rows: [{ id: "A", x: 2, y: 0 }, { id: "B", x: 0, y: 2 },
    { id: "C", x: 1, y: 1.5 }, { id: "missing", x: 5, y: null }, { id: "D", x: 0, y: 1 }] },
  { version: 3, chart: "bar", plot, rows: [{ id: "Z", category: "Z", value: null }, { id: "B", category: "B", value: -1 },
    { id: "A", category: "A", value: 7 }] }
]) {
  const spec = translateChart({ from: "semiotic-static", to: "vega-lite", input, allowLoss: true }).artifact
  const scene = native(input)
  const view = new vega.View(vega.parse(compile(structuredClone(spec)).spec), { renderer: "none" })
  try {
    await view.runAsync()
    const svg = await view.toSVG()
    assert.deepEqual(view.scale("y").domain(), scene.yDomain)
    if (input.chart === "line") {
      assert.deepEqual(view.scale("x").domain(), scene.xDomain)
      assert.match(svg, /d="M120,80L0,0L60,20M0,40Z"/)
    } else {
      assert.deepEqual(view.scale("x").domain(), scene.categories)
      assert.equal((svg.match(/aria-roledescription="bar"/g) ?? []).length, scene.bars.length)
    }
    const round = translateChart({ from: "vega-lite", to: "semiotic-static", input: spec, allowLoss: true })
    assert.deepEqual(native(round.artifact), scene)
  } finally { view.finalize() }
}

const table = tableFromArrays({ key: ["b", "a"], flow: [10n, 20n], extra: new Float32Array([3, 9]) })
const conversion = chartFromArrow(table, { chart: "bar", fields: { id: "key", category: "key", value: "flow" }, plot })
assert.equal(conversion.status, "success")
const scenes = native(conversion.artifact)
assert.deepEqual(scenes.bars.map(({ id, value }) => [id, value]), [["b", 10], ["a", 20]])
const suggestion = suggestChartViews({ intent: "compare-categories", rows: conversion.artifact.rows, fields: { id: "id", category: "category", value: "value" }, plot })
assert.deepEqual(native(suggestion.suggestions[0].request).bars, scenes.bars)
console.log("Vega-Lite compiled and rendered both native charts. Arrow bigint projections and a suggested chart rendered through the native executable.")
