import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { createRequire } from "node:module"

const output = process.argv[2] ?? "target/animation/index.html"
const base = "examples/animation/"
const files = {
  scatter: "packages/browser/dist/semiotic_scatter_wasm.wasm",
  network: "packages/layout-feed/dist/network-author.wasm",
  motion: "packages/host-core/dist/semiotic_motion.wasm"
}
const embedded = Object.entries(files)
  .map(
    ([name, path]) =>
      '<script type="application/octet-stream" id="wasm-' +
      name +
      '">' +
      readFileSync(path).toString("base64") +
      "</script>"
  )
  .join("\n")
const javascript = createRequire(import.meta.url)("esbuild").buildSync({
  entryPoints: [base + "review.mjs"],
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  legalComments: "none"
}).outputFiles[0].text
const sheet = '<link rel="stylesheet" href="./review.css" />'
const entry = '<script type="module" src="./review.mjs"></script>'
const html = readFileSync(base + "index.html", "utf8")
if (!html.includes(sheet) || !html.includes(entry))
  throw Error("Animation review entry points changed")
mkdirSync(dirname(output), { recursive: true })
writeFileSync(
  output,
  html
    .replace(
      sheet,
      () => "<style>" + readFileSync(base + "review.css", "utf8") + "</style>"
    )
    .replace(
      entry,
      () =>
        embedded +
        '<script type="module">' +
        javascript.replaceAll(/<\/script/gi, "<\\/script") +
        "</script>"
    )
)
console.log("Packed the offline animation review in " + output)
