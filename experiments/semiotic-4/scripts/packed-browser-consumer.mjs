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
export async function auditMountedChart(page, selector) {
  const { AxeBuilder } = createRequire(import.meta.url)("@axe-core/playwright")
  const result = await new AxeBuilder({ page }).include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"]).analyze()
  assert.deepEqual(result.violations.map(issue => ({
    rule: issue.id, nodes: issue.nodes.map(node => node.target)
  })), [], "Mounted chart accessibility audit")
}
const browserEngine = process.env.SCATTER_BROWSER ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(browserEngine), "Unknown SCATTER_BROWSER: " + browserEngine)

async function serveConsumer(consumer, entry, pkg, extra) {
  const root = join(consumer, "node_modules", pkg)
  const publicEntry = "/package/" + relative(root, entry).split(sep).join("/")
  assert.ok(entry.startsWith(root + sep), "The bare import must resolve inside the installed tarball")
  const imports = { [pkg]: publicEntry }
  const mounts = [{ prefix: "/package/", root }]
  for (const [i, { name, specifier }] of extra.entries()) {
    const root = join(consumer, "node_modules", name)
    const file = resolveEntry(consumer, specifier)
    assert.ok(file.startsWith(root + sep))
    const prefix = "/optional-" + i + "/"
    imports[specifier] = prefix + relative(root, file).split(sep).join("/")
    mounts.push({ prefix, root })
  }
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
    const mount = mounts.find(({ prefix }) => path.startsWith(prefix))
    if (!mount) { res.writeHead(404).end(); return }
    const file = resolve(mount.root, path.slice(mount.prefix.length))
    const ext = extname(file)
    if (!file.startsWith(mount.root + sep) || ![".js", ".mjs", ".wasm"].includes(ext)) {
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

function resolveEntry(consumer, specifier) {
  return fileURLToPath(execFileSync(process.execPath,
    ["--input-type=module", "-e", `console.log(import.meta.resolve(${JSON.stringify(specifier)}))`],
    { cwd: consumer, encoding: "utf8" }).trim())
}

// Record DOM writes made synchronously inside a real ResizeObserver delivery.
// WebKit can report a skipped notification only intermittently; a synchronous
// write here is detectable on every resize, including on other engines.
export async function checkResizeWrites(page) {
  await page.evaluate(() => {
    const mutations = []
    let deliveries = 0
    window.ResizeObserver = class extends ResizeObserver {
      constructor(deliver) {
        super((entries, observer) => {
          deliveries++
          const changes = new MutationObserver(() => {})
          changes.observe(document.documentElement, { subtree: true, attributes: true, childList: true, characterData: true })
          try { deliver(entries, observer) }
          finally {
            for (const change of changes.takeRecords()) mutations.push([change.target.nodeName, change.attributeName ?? change.type])
            changes.disconnect()
          }
        })
      }
    }
    window.resizeWrites = () => ({ deliveries, mutations })
  })
  return async () => {
    const { deliveries, mutations } = await page.evaluate(() => window.resizeWrites())
    assert.ok(deliveries > 0, "The browser delivered a plot resize")
    assert.deepEqual(mutations, [], "A resize delivery must finish before the chart writes to its DOM")
  }
}

export async function withPackedBrowser(tarball, check, pkg = "@semiotic-experiment/scatter-host", extra = []) {
  const consumer = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-browser-consumer-")))
  let server, browser
  try {
    await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }))
    execFileSync("npm", ["install", "--offline", "--cache", join(consumer, "npm-cache"), "--ignore-scripts", "--no-audit", "--no-fund",
      "--package-lock=false", resolve(tarball), ...extra.map(e => resolve(e.tarball))], { cwd: consumer })
    const entry = resolveEntry(consumer, pkg)
    const site = await serveConsumer(consumer, entry, pkg, extra)
    server = site.server
    browser = await playwright[browserEngine].launch()
    const context = await browser.newContext({ viewport: { width: 1024, height: 900 } })
    const page = await context.newPage()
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
