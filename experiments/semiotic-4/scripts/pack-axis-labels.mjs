import { readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const { build } = createRequire(import.meta.url)("esbuild")
const root = new URL("../", import.meta.url)
const read = name => readFile(new URL(name, root), "utf8")
const wasm = await readFile(new URL("target/wasm32-unknown-unknown/release/semiotic_static_wasm.wasm", root))
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("examples/axis-labels/review.js", root))],
  bundle: true, minify: true, format: "esm", write: false, target: "es2022",
  define: { __SEMIOTIC_AXIS_WASM__: JSON.stringify(wasm.toString("base64")) }
})
const css = await read("examples/axis-labels/review.css")
const html = (await read("examples/axis-labels/index.html"))
  .replace('<link rel="stylesheet" href="./review.css">', () => "<style>" + css + "</style>")
  .replace('<script type="module" src="./review.js"></script>', () => '<script type="module">' + bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + "</script>")
await writeFile(new URL("target/axis-labels.html", root), html)
