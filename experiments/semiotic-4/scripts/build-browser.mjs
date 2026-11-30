import { execFileSync } from "node:child_process"
import { copyFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const experiment = fileURLToPath(new URL("../", import.meta.url))
const browser = join(experiment, "packages/browser")
const target = "wasm32-unknown-unknown"
execFileSync("tsc", ["-p", join(browser, "tsconfig.json")], { cwd: browser, stdio: "inherit" })
execFileSync("cargo", ["build", "--release", "--locked", "--target", target, "-p", "semiotic-scatter-wasm"],
  { cwd: experiment, stdio: "inherit" })
const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1", "--locked"],
  { cwd: experiment, encoding: "utf8" }))
const artifact = "semiotic_scatter_wasm.wasm"
copyFileSync(join(metadata.target_directory, target, "release", artifact), join(browser, "dist", artifact))
