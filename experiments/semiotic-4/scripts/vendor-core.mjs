import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const core = join(root, "packages/host-core")
let built = false

/**
 * Compile the shared host core once per process. A consumer's `tsconfig.json`
 * lists `../host-core/dist` in `rootDirs`, so its sources import
 * `./core/tooltip.js` and resolve the declarations written here.
 */
export function buildCore() {
  if (built) return
  rmSync(join(core, "dist"), { recursive: true, force: true })
  execFileSync("tsc", ["-p", join(core, "tsconfig.json")], { cwd: core, stdio: "inherit" })
  built = true
}

/**
 * Copy the compiled core into a consumer's `dist/core`. Each package's
 * tarball then carries its own copy and installs with no sibling package.
 */
export function vendorCore(dist) {
  buildCore()
  const destination = join(dist, "core")
  rmSync(destination, { recursive: true, force: true })
  mkdirSync(dist, { recursive: true })
  cpSync(join(core, "dist/core"), destination, { recursive: true })
}

/**
 * Copy only the core modules a package's own output imports, with their
 * declarations, following imports between core modules. The sealed snapshot
 * player ships no engine loader, so its tarball must not carry one.
 */
export function vendorReachable(dist) {
  buildCore()
  const source = join(core, "dist")
  const pending = readdirSync(dist, { recursive: true }).map(file => join(dist, String(file))).filter(file => /\.(js|d\.ts)$/.test(file))
  const seen = new Set(pending)
  while (pending.length) {
    const file = pending.pop()
    for (const [, specifier] of readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)) {
      for (const target of [resolve(dirname(file), specifier), resolve(dirname(file), specifier).replace(/\.js$/, ".d.ts")]) {
        if (seen.has(target)) continue
        seen.add(target)
        const origin = join(source, relative(dist, target))
        if (existsSync(target)) continue
        if (!existsSync(origin)) throw new Error("Unresolved import " + specifier + " in " + relative(dist, file))
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(origin, target)
        pending.push(target)
      }
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) buildCore()
