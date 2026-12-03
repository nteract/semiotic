import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
const root = new URL("../", import.meta.url)
const { build } = createRequire(import.meta.url)("esbuild")
const wasm = await readFile(
  new URL("packages/static-host/dist/semiotic_static_wasm.wasm", root)
)
const js = await build({
  entryPoints: [fileURLToPath(new URL("examples/annotations/review.js", root))],
  bundle: true,
  write: false,
  format: "esm",
  target: "es2022",
  minify: true,
  define: { __ANNOTATION_WASM__: JSON.stringify(wasm.toString("base64")) }
})
const page = await readFile(
  new URL("examples/annotations/index.html", root),
  "utf8"
)
const out = new URL("target/annotations/", root)
await mkdir(out, { recursive: true })
await writeFile(
  new URL("index.html", out),
  page.replace(
    '<script type="module" src="./review.js"></script>',
    () =>
      '<script type="module">' +
      js.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") +
      "</script>"
  )
)
