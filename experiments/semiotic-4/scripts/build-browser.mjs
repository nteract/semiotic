import { buildAnimation } from "./build-animation.mjs"
import { vendorCore } from "./vendor-core.mjs"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
import { appendFileSync, copyFileSync, readFileSync, rmSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const experiment = fileURLToPath(new URL("../", import.meta.url))
const isStatic = process.argv[2] === "static"
const browser = join(experiment, "packages", isStatic ? "static-host" : "browser")
const crate = isStatic ? "semiotic-static-wasm" : "semiotic-scatter-wasm"
const target = "wasm32-unknown-unknown"
// A repeated build must not ship a module that an earlier build emitted.
rmSync(join(browser, "dist"), { recursive: true, force: true })
// The host's sources import the shared core and the animation client by
// relative path. Their compiled modules and declarations are placed first,
// so the host compiles against exactly the files its tarball ships.
vendorCore(join(browser, "dist"))
buildAnimation(join(browser, "dist"))
execFileSync("tsc", ["-p", join(browser, "tsconfig.json")], { cwd: browser, stdio: "inherit" })
execFileSync("cargo", ["build", "--release", "--locked", "--target", target, "-p", crate],
  { cwd: experiment, stdio: "inherit" })
const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1", "--locked"],
  { cwd: experiment, encoding: "utf8" }))
const artifact = crate.replaceAll("-", "_") + ".wasm"
copyFileSync(join(metadata.target_directory, target, "release", artifact), join(browser, "dist", artifact))


if (isStatic) {
  const { build } = createRequire(import.meta.url)("esbuild")
  const mathFile = join(browser, "dist/annotation-math.mjs")
  const { metafile } = await build({
    absWorkingDir: experiment, metafile: true,
    entryPoints: [join(experiment, "scripts/annotation-math-entry.mjs")],
    outfile: mathFile,
    nodePaths: (process.env.NODE_PATH ?? "").split(delimiter).filter(Boolean),
    bundle: true, format: "esm", minify: true, target: "es2022"
  })
  const notices = new Set([readFileSync(join(experiment, "../../LICENSE"), "utf8")])
  for (const output of Object.values(metafile.outputs)) {
    for (const [input, use] of Object.entries(output.inputs)) {
      const dependency = resolve(experiment, input).replaceAll("\\", "/").match(/^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)
      if (dependency && use.bytesInOutput) notices.add(readFileSync(join(dependency[1], "LICENSE"), "utf8"))
    }
  }
  appendFileSync(mathFile, "\n/*!\n" + [...notices].join("\n\n").replaceAll("*/", "* /") + "\n*/\n")
}
