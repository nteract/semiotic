import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"

const [wasm, output, profile] = process.argv.slice(2)
if (!wasm || !output)
  throw Error("Usage: node scripts/pack-network-author.mjs WASM OUTPUT.html")
const processReview = profile === "--process-optimality"
const directory = processReview
  ? "examples/process-optimality/"
  : "examples/network-author/"
const contents = (name) => readFileSync(directory + name, "utf8")
const html = contents("index.html")
const sheet = '<link rel="stylesheet" href="./review.css" />'
const entry = '<script type="module" src="./review.js"></script>'
assert.ok(
  html.includes(sheet) && html.includes(entry),
  "Review entry points changed"
)
const bundle = createRequire(import.meta.url)("esbuild").buildSync({
  entryPoints: [directory + "review.js"],
  bundle: true,
  platform: "browser",
  format: "esm",
  write: false,
  legalComments: "none"
}).outputFiles[0].text
const examples = (
  processReview ? ["flows"] : ["flows", "families", "dependency-matrix"]
).flatMap((name) =>
  JSON.parse(readFileSync("fixtures/network-author/" + name + ".json", "utf8"))
)
if (processReview)
  examples.push({
    id: "certified-timed",
    input: JSON.parse(
      readFileSync("fixtures/network/process-arrangement-timed.json", "utf8")
    )
  })
const embedded =
  '<script type="application/json" id="embedded-examples">' +
  JSON.stringify(examples).replaceAll("<", "\\u003c") +
  "</script>"
const bytes =
  '<script type="application/octet-stream" id="embedded-wasm">' +
  readFileSync(wasm).toString("base64") +
  "</script>"
const script =
  '<script type="module">' +
  bundle.replace(/<\/script/gi, "<\\/script") +
  "</script>"
writeFileSync(
  output,
  html
    .replace(sheet, () => "<style>" + contents("review.css") + "</style>")
    .replace(entry, () => [embedded, bytes, script].join("\n"))
)
