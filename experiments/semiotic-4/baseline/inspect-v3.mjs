// Run with the pinned, built v3 checkout as the working directory.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const revision = "71fe19895621e33e8aaaca1aebeae42d9fe5d49a"
const root = process.cwd()
const json = (path) => JSON.parse(readFileSync(path, "utf8"))
const pkg = json("package.json")
execFileSync("git", ["diff", "--quiet", revision, "--", "package.json", "package-lock.json", "src", "scripts", "ai", "spec", "tsconfig.json"])
const require = createRequire(join(root, "package.json"))
require("./scripts/lib/mcp-bundle-freshness.cjs").assertFreshMcpBundles(root)
const { publicJavaScriptEntrypoints } = await import(pathToFileURL(resolve("scripts/lib/public-entrypoints.mjs")))
const entries = publicJavaScriptEntrypoints(pkg)
const references = new Map()
const imports = execFileSync("git", ["grep", "-I", "-o", "-E",
  `((from|import)[[:space:]]+|(import|require)[[:space:]]*[(][[:space:]]*)["']semiotic(/[^"']+)?["']`,
  revision, "--", "docs/src", "scripts/fixtures", "integration-tests", "consumer-contracts"
], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
for (const line of imports.trimEnd().split("\n")) {
  const match = line.match(/^[^:]+:([^:]+\.[cm]?[jt]sx?):.*?["'](semiotic(?:\/[^"']+)?)["']$/)
  if (!match) continue
  const [, file, specifier] = match
  const examples = references.get(specifier) ?? {}
  const group = file.startsWith("docs/src/") ? "docs" : "consumerFixture"
  examples[group] ??= file
  references.set(specifier, examples)
}

// Exercise a real public import from the unpacked tarball. Record any React
// resolution during module initialization, even when an entry catches errors.
const probe = `
  import { createRequire, registerHooks } from "node:module"
  const peers = new Set()
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (/^react(?:-dom)?(?:\\/|$)/.test(specifier)) peers.add(specifier)
      return nextResolve(specifier, context)
    }
  })
  const [entry, format] = process.argv.slice(1)
  const api = format === "esm" ? await import(entry) : createRequire(import.meta.url)(entry)
  if (!Object.keys(api).length) throw new Error("Empty module: " + entry)
  console.log(JSON.stringify([...peers].sort()))
`

const temp = mkdtempSync(join(tmpdir(), "semiotic-v3-inventory-"))
try {
  const packed = JSON.parse(execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temp, "--cache", join(temp, "npm-cache")], { encoding: "utf8" }))
  const modules = join(temp, "node_modules")
  const dest = join(modules, pkg.name)
  mkdirSync(dest, { recursive: true })
  execFileSync("tar", ["-xf", join(temp, packed[0].filename), "--strip-components=1", "-C", dest])
  // Resolve installed, lockfile-backed dependencies offline. Semiotic itself
  // always resolves from the tarball outside the checkout.
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies })) {
    const installed = join(root, "node_modules", name)
    if (!existsSync(installed)) continue
    const link = join(modules, name)
    mkdirSync(dirname(link), { recursive: true })
    symlinkSync(installed, link, "dir")
  }

  const coreImports = []
  for (const { subpath, specifier } of entries.filter(({ subpath }) => subpath.endsWith("/core"))) {
    const row = { subpath }
    for (const format of ["esm", "cjs"]) {
      const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", probe, specifier, format], {
        cwd: temp, encoding: "utf8"
      })
      row[format] = JSON.parse(stdout)
    }
    coreImports.push(row)
  }

  const discovery = json("ai/surface-manifest.json").components
  const inventory = {
    revision, version: pkg.version,
    entries: entries.map(({ subpath, specifier, sourcePath, stableApi }) => ({
      subpath, sourcePath, stableApi, inRepoReferences: references.get(specifier) ?? {}
    })),
    resources: Object.keys(pkg.exports).filter((key) => !entries.some((entry) => entry.subpath === key)),
    bins: pkg.bin, discoveryCategories: discovery.categories, coreImports
  }
  console.log(JSON.stringify(inventory, null, 2))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
