import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { createRequire } from "node:module"
import { buildTimeReplay } from "./build-time-replay.mjs"

const output = process.argv[2] ?? "target/time-charts/index.html"
const source = "examples/time-charts/"
const wasm = readFileSync(process.argv[3] ?? buildTimeReplay()).toString("base64")
const js = createRequire(import.meta.url)("esbuild").buildSync({
  entryPoints: [source + "review.mjs"], bundle: true, format: "esm", platform: "browser", write: false, legalComments: "none"
}).outputFiles[0].text
const html = readFileSync(source + "index.html", "utf8")
const entry = '<script type="module" src="./review.mjs"></script>'
if (!html.includes(entry)) throw Error("Time chart entry changed")
mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, html.replace(entry, () =>
  '<script type="application/octet-stream" id="time-plot-wasm">' + wasm + '</script><script type="module">' +
  js.replace(/<\/script/gi, "<\\/script") + "</script>"))
console.log("Packed historical waterfall and swarm comparison in " + output)
