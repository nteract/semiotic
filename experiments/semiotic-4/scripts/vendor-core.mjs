import { buildAnimation } from "./build-animation.mjs"
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const core = join(root, "packages/host-core")
let built = false

/**
 * Compile the shared host core once per process, into `dist/core` of its own
 * package. The hosts import it by name, `@semiotic-experiment/host-core/core/tooltip.js`,
 * so one installed copy serves every host on a page.
 */
export function buildCore() {
  if (built) return
  rmSync(join(core, "dist/core"), { recursive: true, force: true })
  execFileSync("tsc", ["-p", join(core, "tsconfig.json")], { cwd: core, stdio: "inherit" })
  linkCore()
  built = true
}

/**
 * The whole shared package: the core and, beside it, the animation client
 * with its engine. This is what a host compiles against and what is packed.
 */
export function buildShared() {
  buildCore()
  buildAnimation(join(core, "dist"))
}

/**
 * The experiment installs nothing, so a host compiled or run from this
 * checkout finds the shared package through one link in `node_modules`,
 * the place an installed tarball would sit. A link this build did not make
 * is left alone.
 */
function linkCore() {
  const scope = join(root, "node_modules/@semiotic-experiment")
  const link = join(scope, "host-core")
  const present = lstatSync(link, { throwIfNoEntry: false })
  if (present?.isSymbolicLink() && resolve(scope, readlinkSync(link)) === core) return
  if (present) throw new Error(link + " is not the link to packages/host-core that this build keeps")
  mkdirSync(scope, { recursive: true })
  symlinkSync(relative(scope, core), link, "junction")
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

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.includes("--package")) buildShared()
  else buildCore()
}
