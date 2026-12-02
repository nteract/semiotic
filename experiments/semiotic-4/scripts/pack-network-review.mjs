import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"

const [output] = process.argv.slice(2)
if (!output)
  throw Error("Usage: node scripts/pack-network-review.mjs OUTPUT.html")
const directory = "examples/network-review/"
const contents = (name) => readFileSync(directory + name, "utf8")
const html = contents("index.html")
const sheet = /<link rel="stylesheet" href="\.\/review\.css"\s*\/?>/
const entry = '<script type="module" src="./review.js"></script>'
assert.ok(
  sheet.test(html) && html.includes(entry),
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
const gallery = JSON.stringify(
  JSON.parse(contents("verified.gallery.json"))
).replaceAll("<", "\\u003c")
const data =
  '<script type="application/json" id="embedded-gallery">' +
  gallery +
  "</script>"
const script =
  '<script type="module">' +
  bundle.replace(/<\/script/gi, "<\\/script") +
  "</script>"
writeFileSync(
  output,
  html
    .replace(sheet, () => "<style>" + contents("review.css") + "</style>")
    .replace(entry, () => data + "\n" + script)
)
