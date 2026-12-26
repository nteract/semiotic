import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync
} from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { docsEntryContract } from "./scripts/check-docs-entry-contract.mjs"
import { docsTaskPackets } from "./scripts/lib/docs-task-packets.mjs"
import { browserProcessDefines, semioticSourceAliases } from "./vite.shared.mjs"

const repoRoot = dirname(fileURLToPath(import.meta.url))
const docsRoot = resolve(repoRoot, "docs/public")

function copyDocsPublicAssets(outDir, handbook, pages) {
  const machineFiles = new Map()
  if (handbook) {
    machineFiles.set("/chart-report.json", resolve(repoRoot, "experiments/semiotic-4/target/docs-assets/chart-report.json"))
    machineFiles.set(pages ? "/examples/chart-updates/index.html" : "/v4-examples/chart-updates/index.html", resolve(repoRoot, "experiments/semiotic-4/target/chart-updates/index.html"))
    for (const name of ["llms.txt", "llms-full.txt"]) {
      machineFiles.set(
        "/" + name,
        resolve(repoRoot, "experiments/semiotic-4/target/docs-assets", name)
      )
      if (!pages) machineFiles.set("/v3/" + name, resolve(docsRoot, name))
    }
  }
  return {
    name: "copy-docs-public-assets",
    configureServer(server) {
      if (!handbook) return
      server.middlewares.use((req, res, next) => {
        const source = machineFiles.get(req.url?.split("?")[0])
        if (!source || !["GET", "HEAD"].includes(req.method)) return next()
        const body = readFileSync(source)
        res.setHeader("Content-Type", source.endsWith(".json") ? "application/json" :
          source.endsWith(".html") ? "text/html; charset=utf-8" : "text/plain; charset=utf-8")
        res.setHeader("Content-Length", body.byteLength)
        res.end(req.method === "HEAD" ? undefined : body)
      })
    },
    closeBundle() {
      if (!existsSync(docsRoot)) return
      mkdirSync(outDir, { recursive: true })
      for (const entry of readdirSync(docsRoot)) {
        if (entry === "index.html" || entry === ".DS_Store") continue
        if (machineFiles.has("/" + entry)) continue
        const source = join(docsRoot, entry)
        const target = join(outDir, entry)
        if (statSync(source).isDirectory()) {
          cpSync(source, target, {
            recursive: true,
            // Finder metadata is ignored by Git but must not leak into the
            // deployed asset tree or make local payload checks host-specific.
            filter: (path) => basename(path) !== ".DS_Store"
          })
        } else {
          copyFileSync(source, target)
        }
      }
      for (const [url, source] of machineFiles) {
        const target = join(outDir, url.slice(1))
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(source, target)
      }
    }
  }
}

function docsDevEntrypoint(docsEntryPath, handbook, pages) {
  const entryUrl = `/@fs/${docsEntryPath}`
  const docsEntrypointRE = /^\/src\/index\.(?:js|jsx|ts|tsx)$/
  const rewriteHtml = (html) =>
    (handbook
      ? readFileSync(resolve(repoRoot, "docs/src/v4/shell.html"), "utf8")
      : html
    )
      .replace('href="./prism.css"', 'href="/prism.css"')
      .replace('href="./semiotic.css"', 'href="/semiotic.css"')
      .replace(
        'href="./assets/img/favicon.png"',
        'href="/assets/img/favicon.png"'
      )
      .replace('src="./prism.js"', 'src="/prism.js"')
      .replace(
        /src=(["'])(?:\.\.\/src\/index\.jsx|\/src\/index\.jsx|\/src\/index\.tsx|\/src\/index\.ts|\/src\/index\.js)\1/g,
        `src="${entryUrl}"`
      )

  return {
    name: "docs-dev-entrypoint",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const pathname = req.url?.split("?")[0]
        if (pathname && docsEntrypointRE.test(pathname)) {
          req.url = `${entryUrl}${req.url?.slice(pathname.length)}`
        }
        const acceptsHtml = req.headers.accept?.includes("text/html")
        if (
          req.method === "GET" &&
          acceptsHtml &&
          pathname &&
          !pathname.includes(".")
        ) {
          req.url = "/index.html"
        }
        next()
      })
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, context) {
        if (handbook && context.filename !== resolve(docsRoot, "index.html"))
          return html
        const shell = rewriteHtml(html)
        return pages ? shell.replace(/(href|src)="\/(assets\/img\/|prism\.)/g, '$1="/v4/$2') : shell
      }
    }
  }
}

export default defineConfig(({ mode, command, docsOutDir }) => {
  const pages = mode === "v4-pages"
  const handbook = pages || mode === "v4"
  const outDir = docsOutDir ?? resolve(
    repoRoot,
    pages ? "experiments/semiotic-4/target/pages/v4" : handbook ? "experiments/semiotic-4/target/docs" : "docs/build"
  )
  const docsEntryPath = resolve(
    repoRoot,
    handbook ? "docs/src/v4/index.jsx" : "docs/src/index.jsx"
  )
  return {
    // Docs and package examples can run together with different source aliases.
    // Sharing Vite's optimized-dependency cache invalidates lazy SVG exports.
    cacheDir: resolve(
      repoRoot,
      handbook
        ? "experiments/semiotic-4/target/docs-cache"
        : "node_modules/.vite-docs"
    ),
    root: docsRoot,
    base: pages ? "/v4/" : handbook ? "/" : "./",
    publicDir: false,
    plugins: [
      docsDevEntrypoint(docsEntryPath, handbook, pages),
      react({
        include: [/docs\/src\/.*\.[jt]sx$/, /src\/components\/.*\.tsx$/],
        exclude: [/dist\//, /node_modules\//]
      }),
      docsEntryContract({ entryPath: docsEntryPath }),
      copyDocsPublicAssets(outDir, handbook, pages),
      // Task packets have one committed copy (ai/task-packets); expose it at /tasks/.
      docsTaskPackets({ root: repoRoot, outDir })
    ],
    resolve: {
      alias: [...semioticSourceAliases(repoRoot), ...(handbook ? [
        { find: "@semiotic-experiment/chart-feeds/framework", replacement: resolve(repoRoot, "experiments/semiotic-4/packages/layout-feed/framework.mjs") },
        { find: "@semiotic-experiment/scatter-react", replacement: resolve(repoRoot, "experiments/semiotic-4/packages/react/src") },
        { find: "@semiotic-experiment/scatter-host", replacement: resolve(repoRoot, "experiments/semiotic-4/packages/browser/dist/index.js") },
        { find: "@semiotic-experiment/static-host", replacement: resolve(repoRoot, "experiments/semiotic-4/packages/static-host/dist/index.js") },
        { find: "@semiotic-experiment/dom-adapters/web-components", replacement: resolve(repoRoot, "experiments/semiotic-4/packages/dom-adapters/dist/web-components.js") }
      ] : [])]
    },
    define: browserProcessDefines(
      handbook && command === "build" ? "production" : mode
    ),
    server: {
      host: "127.0.0.1",
      port: 3000,
      fs: {
        allow: [repoRoot]
      }
    },
    build: {
      outDir,
      emptyOutDir: true,
      // Large Natural Earth and authored-example datasets are route-lazy and
      // compress well. The post-build docs asset gate enforces both raw and gzip
      // transfer budgets, so keep Vite's raw-only warning aligned with that
      // explicit 900 kB ceiling instead of emitting unactionable 500 kB noise.
      chunkSizeWarningLimit: 900
    }
  }
})
