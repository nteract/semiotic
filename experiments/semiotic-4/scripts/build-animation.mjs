import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
export function buildAnimation(destination, { declarations = true } = {}) {
  const dist = resolve(root, "packages/animation/dist")
  mkdirSync(dist, { recursive: true })
  if (declarations) execFileSync("tsc", ["-p", "packages/animation"], {cwd: root, stdio: "inherit"})
  execFileSync("cargo", ["build", "--locked", "--release", "--lib", "-p", "semiotic-motion", "--target", "wasm32-unknown-unknown"], {cwd: root, stdio: "inherit"})
  const target = JSON.parse(execFileSync("cargo", ["metadata", "--locked", "--no-deps", "--format-version=1"], {cwd: root})).target_directory
  const wasm = resolve(target, "wasm32-unknown-unknown/release/semiotic_motion.wasm")
  const key = "sha256:" + createHash("sha256").update(readFileSync(wasm)).digest("hex")
  for (const dir of new Set(declarations ? [dist,destination] : [destination])) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(resolve(dir, "motion-asset.js"), "export const motionAssetId = " + JSON.stringify(key) + "\n")
    copyFileSync(wasm, resolve(dir, "semiotic_motion.wasm"))
    copyFileSync(resolve(root, "contracts/animation.schema.json"), resolve(dir, "animation.schema.json"))
  }
  if (declarations && destination !== dist) {
    for (const file of ["animation.js","animation.d.ts","animation-spec.js","animation-spec.d.ts","svg-marks.js","svg-marks.d.ts","motion-asset.d.ts"]) copyFileSync(resolve(dist,file), resolve(destination,file))
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  buildAnimation(resolve(root, "packages/animation/dist"))
