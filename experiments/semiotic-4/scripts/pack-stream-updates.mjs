import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { createRequire } from "node:module"

const output = process.argv[2] ?? "target/stream-updates/index.html"
const replay = process.argv[3]
const example = "examples/stream-updates/"
const assets = {
  scatter: "packages/browser/dist/semiotic_scatter_wasm.wasm",
  static: "packages/static-host/dist/semiotic_static_wasm.wasm",
  network: "target/network-author.wasm",
  physics: "target/physics-feed.wasm",
  count: "target/count-feed.wasm"
}
const bytes = Object.entries(assets).map(
  ([key, file]) =>
    '<script type="application/octet-stream" id="wasm-' +
    key +
    '">' +
    readFileSync(file).toString("base64") +
    "</script>"
)
const js = createRequire(import.meta.url)("esbuild").buildSync({
  entryPoints: [example + "review.js"],
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  legalComments: "none"
}).outputFiles[0].text
const html = readFileSync(example + "index.html", "utf8")
const stylesheet = '<link rel="stylesheet" href="./review.css" />'
const entry = '<script type="module" src="./review.js"></script>'
if (!html.includes(stylesheet) || !html.includes(entry))
  throw Error("Streaming review entry points changed")
mkdirSync(dirname(output), { recursive: true })
execFileSync(
  process.execPath,
  ["scripts/pack-time-charts.mjs", join(dirname(output), "time-charts.html"), ...(replay ? [replay] : [])],
  { stdio: "inherit" }
)
writeFileSync(
  output,
  html
    .replaceAll("../time-charts/index.html#", "./time-charts.html#")
    .replace(
      stylesheet,
      () =>
        "<style>" + readFileSync(example + "review.css", "utf8") + "</style>"
    )
    .replace(
      entry,
      () =>
        bytes.join("\n") +
        '<script type="module">' +
        js.replaceAll(/<\/script/gi, "<\\/script") +
        "</script>"
    )
)
console.log("Packed streaming review in " + output)
