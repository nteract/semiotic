import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const root = new URL("../", import.meta.url)
const { build } = createRequire(import.meta.url)("esbuild")
const assets = {}
for (const [name, path] of Object.entries({
  counts: "layout-feed/dist/count-feed.wasm",
  waterfall: "layout-feed/dist/time-plot.wasm",
  rects: "layout-feed/dist/rect-view.wasm",
  line: "static-host/dist/semiotic_static_wasm.wasm",
  scatterplot: "browser/dist/semiotic_scatter_wasm.wasm",
  animation: "layout-feed/dist/semiotic_motion.wasm"
})) {
  assets[name] = (await readFile(new URL("packages/" + path, root))).toString("base64")
}
const {outputFiles} = await build({
  entryPoints: [fileURLToPath(new URL("examples/chart-updates/review.mjs", root))],
  bundle: true, write: false, format: "esm", target: "es2022", minify: true,
  define: { __CHART_WASM__: JSON.stringify(assets) }
})
const html = await readFile(new URL("examples/chart-updates/index.html", root), "utf8")
const out = new URL("target/chart-updates/", root)
await mkdir(out, {recursive:true})
await writeFile(new URL("index.html", out), html.replace('<script type="module" src="./review.mjs"></script>',
  () => '<script type="module">' + outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + "</script>"))
