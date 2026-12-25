import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { extname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { withDependencies } from "./packed-dependencies.mjs"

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
  // A host imports the package it shares with the other hosts by name. On a page with no bundler that
  // name is one import-map prefix, the line an author writes: "<name>/" to the package's dist folder.
  const shared = new Set([pkg, ...extra.map(({ name }) => name)].flatMap(name =>
    Object.keys(JSON.parse(readFileSync(join(consumer, "node_modules", name, "package.json"), "utf8")).dependencies ?? {})))
  for (const [i, name] of [...shared].entries()) {
    const root = join(consumer, "node_modules", name)
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
    assert.equal(manifest.exports?.["./*.js"]?.import, "./dist/*.js", name + " must map every module to its dist folder")
    imports[name + "/"] = "/shared-" + i + "/"
    mounts.push({ prefix: "/shared-" + i + "/", root: join(root, "dist") })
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
    if (!file.startsWith(mount.root + sep) || ![".js", ".mjs", ".wasm", ".json"].includes(ext)) {
      res.writeHead(404).end()
      return
    }
    try {
      const bytes = await readFile(file)
      if (ext === ".wasm") wasmRequests.push({ file, bytes: bytes.length })
      const type = ext === ".json" ? "application/json" : ext === ".wasm" ? "application/wasm" : "text/javascript"
      res.writeHead(200, { "Content-Type": type }).end(bytes)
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

// Check the public placement contract from painted rectangles. Tall bars can be
// much farther from their centers than from the edge facing the tooltip.
export async function assertBesideTooltip(mark, tooltip, pointer, canvasMark) {
  const tipElement = await tooltip.elementHandle()
  assert.ok(tipElement, "Tooltip is mounted")
  try {
    const result = await mark.evaluate((mark, { tip, pointer, canvasMark }) => {
      const m = canvasMark ? DOMRect.fromRect(canvasMark) : mark.getBoundingClientRect()
      const t = tip.getBoundingClientRect()
      const plot = tip.offsetParent, p = plot.getBoundingClientRect()
      const sx = p.width / plot.offsetWidth, sy = p.height / plot.offsetHeight
      const left = p.left + plot.clientLeft * sx, top = p.top + plot.clientTop * sy
      const right = left + plot.clientWidth * sx, bottom = top + plot.clientHeight * sy
      const graphic = plot.querySelector(":scope > svg, :scope > canvas").getBoundingClientRect()
      const x = pointer?.x ?? (m.left + m.right) / 2, y = pointer?.y ?? (m.top + m.bottom) / 2
      const epsilon = 1.5 * Math.max(1, sx, sy)
      const at = (gap, space, size, scale, aligned) => aligned && space + epsilon >= size &&
        Math.abs(gap - Math.min(6 * scale, space - size)) <= epsilon
      const alignedX = t.left - epsilon <= x && x <= t.right + epsilon
      const alignedY = t.top - epsilon <= y && y <= t.bottom + epsilon
      const beside = at(t.left - m.right, right - m.right, t.width, sx, alignedY) ||
        at(m.left - t.right, m.left - left, t.width, sx, alignedY) ||
        at(m.top - t.bottom, m.top - top, t.height, sy, alignedX) ||
        at(t.top - m.bottom, bottom - m.bottom, t.height, sy, alignedX)
      const contained = t.width > 0 && t.height > 0 && t.left >= graphic.left - epsilon && t.right <= graphic.right + epsilon &&
        t.top >= graphic.top - epsilon && t.bottom <= graphic.bottom + epsilon
      return { beside, contained, mark: m.toJSON(), tip: t.toJSON(), plot: p.toJSON() }
    }, { tip: tipElement, pointer, canvasMark })
    assert.ok(result.contained && result.beside, "Tooltip must fit its plot and face a clear, aligned mark edge: " + JSON.stringify(result))
  } finally { await tipElement.dispose() }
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

export async function withPackedBrowser(tarball, check, pkg = "@semiotic-experiment/scatter-host", extra = [], contextOptions = {}) {
  const consumer = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-browser-consumer-")))
  let server, browser
  try {
    await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }))
    execFileSync("npm", ["install", "--offline", "--cache", join(consumer, "npm-cache"), "--ignore-scripts", "--no-audit", "--no-fund",
      "--package-lock=false", ...withDependencies([tarball, ...extra.map(e => e.tarball)])], { cwd: consumer })
    const entry = resolveEntry(consumer, pkg)
    const site = await serveConsumer(consumer, entry, pkg, extra)
    server = site.server
    browser = await playwright[browserEngine].launch()
    const context = await browser.newContext({ viewport: { width: 1024, height: 900 }, ...contextOptions })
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
