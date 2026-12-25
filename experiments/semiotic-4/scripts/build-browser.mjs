import { buildShared } from "./vendor-core.mjs"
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
// The host's sources import the shared core and the animation client from
// the package it depends on. That package is built first, so the host
// compiles against exactly the files installed beside it.
buildShared()
execFileSync("tsc", ["-p", join(browser, "tsconfig.json")], { cwd: browser, stdio: "inherit" })
execFileSync("cargo", ["build", "--release", "--locked", "--target", target, "-p", crate],
  { cwd: experiment, stdio: "inherit" })
const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1", "--locked"],
  { cwd: experiment, encoding: "utf8" }))
const artifact = crate.replaceAll("-", "_") + ".wasm"
copyFileSync(join(metadata.target_directory, target, "release", artifact), join(browser, "dist", artifact))

const { build } = createRequire(import.meta.url)("esbuild")
if (!isStatic) {
  // A worker reads no import map, so on a page with no bundler it cannot find the shared package by
  // name. Its entry is therefore one file that carries everything the worker runs. The engine stays a
  // file beside it.
  const entry = join(browser, "dist/worker-entry.js")
  await build({ absWorkingDir: experiment, entryPoints: [entry], outfile: entry, allowOverwrite: true,
    bundle: true, format: "esm", target: "es2022" })
}
if (isStatic) {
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
