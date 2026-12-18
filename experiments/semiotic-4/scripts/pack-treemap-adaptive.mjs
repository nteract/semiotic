// Run after building chart-feeds. The local replay needs no server or network.
import { buildSync } from "esbuild"
import { readFileSync, writeFileSync } from "node:fs"

const html = readFileSync("examples/treemap-adaptive.html", "utf8")
const data = readFileSync("fixtures/network/treemap-adaptive.json", "utf8")
const assets = ["network-author", "rect-view"].map((name) => {
  const bytes = readFileSync("packages/layout-feed/dist/" + name + ".wasm").toString("base64")
  return '<script type="application/octet-stream" id="' + name + '">' + bytes + "</script>"
})
const code = buildSync({
  entryPoints: ["examples/treemap-adaptive.mjs"],
  bundle: true,
  write: false,
  format: "esm"
}).outputFiles[0].text
const escape = (value) => value.replaceAll(/<\/script/gi, "<\\/script")
const entry = '<script type="module" src="./treemap-adaptive.mjs"></script>'
if (!html.includes(entry)) throw Error("Treemap entry changed")
writeFileSync(
  "target/treemap-adaptive.html",
  html.replace(
    entry,
    () =>
      '<script type="application/json" id="embedded-treemap">' +
      escape(data) +
      "</script>\n" +
      assets.join("\n") +
      '\n<script type="module">' +
      escape(code) +
      "</script>"
  )
)
