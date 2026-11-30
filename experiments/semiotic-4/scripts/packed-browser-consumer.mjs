import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { extname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const playwright = createRequire(import.meta.url)("playwright")
const browserEngine = process.env.SCATTER_BROWSER ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(browserEngine), "Unknown SCATTER_BROWSER: " + browserEngine)

async function serveConsumer(consumer, entry, pkg) {
  const root = join(consumer, "node_modules", pkg)
  const publicEntry = "/package/" + relative(root, entry).split(sep).join("/")
  assert.ok(entry.startsWith(root + sep), "The bare import must resolve inside the installed tarball")
  const imports = { [pkg]: publicEntry }
  const html = `<!DOCTYPE html><html lang="en"><head><title>External chart host consumer</title>
    <script type="importmap">${JSON.stringify({ imports })}</script></head><body>
    <main id="first"><p id="keep">Consumer content</p></main><aside id="second"></aside></body></html>`
  const wasmRequests = []
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname
    if (path === "/") {
      res.writeHead(200, { "Content-Type": "text/html" }).end(html)
      return
    }
    const file = resolve(root, "." + path.slice("/package".length))
    const ext = extname(file)
    if (!path.startsWith("/package/") || !file.startsWith(root + sep) || ![".js", ".mjs", ".wasm"].includes(ext)) {
      res.writeHead(404).end()
      return
    }
    try {
      const bytes = await readFile(file)
      if (ext === ".wasm") wasmRequests.push({ file, bytes: bytes.length })
      res.writeHead(200, { "Content-Type": ext === ".wasm" ? "application/wasm" : "text/javascript" }).end(bytes)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return { server, url: `http://127.0.0.1:${server.address().port}/`, wasmRequests }
}

export async function withPackedBrowser(tarball, check, pkg = "@semiotic-experiment/scatter-host") {
  const consumer = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-browser-consumer-")))
  let server, browser
  try {
    await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }))
    execFileSync("npm", ["install", "--offline", "--cache", join(consumer, "npm-cache"), "--ignore-scripts", "--no-audit", "--no-fund",
      "--package-lock=false", resolve(tarball)], { cwd: consumer })
    const entry = fileURLToPath(execFileSync(process.execPath,
      ["--input-type=module", "-e", `console.log(import.meta.resolve(${JSON.stringify(pkg)}))`],
      { cwd: consumer, encoding: "utf8" }).trim())
    const site = await serveConsumer(consumer, entry, pkg)
    server = site.server
    browser = await playwright[browserEngine].launch()
    const page = await browser.newPage({ viewport: { width: 1024, height: 900 } })
    const errors = []
    page.on("pageerror", err => errors.push(err.message))
    await page.goto(site.url)
    await check({ page, browser, browserEngine, consumer, entry, url: site.url, wasmRequests: site.wasmRequests })
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    if (server) {
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
    await rm(consumer, { recursive: true, force: true })
  }
}
