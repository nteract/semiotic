import { buildAnimation } from "./build-animation.mjs"
import { execFileSync } from "node:child_process"
import { copyFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const experiment = fileURLToPath(new URL("../", import.meta.url))
const isStatic = process.argv[2] === "static"
const browser = join(experiment, "packages", isStatic ? "static-host" : "browser")
const crate = isStatic ? "semiotic-static-wasm" : "semiotic-scatter-wasm"
const target = "wasm32-unknown-unknown"
execFileSync("tsc", ["-p", join(browser, "tsconfig.json")], { cwd: browser, stdio: "inherit" })
execFileSync("cargo", ["build", "--release", "--locked", "--target", target, "-p", crate],
  { cwd: experiment, stdio: "inherit" })
const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1", "--locked"],
  { cwd: experiment, encoding: "utf8" }))
const artifact = crate.replaceAll("-", "_") + ".wasm"
copyFileSync(join(metadata.target_directory, target, "release", artifact), join(browser, "dist", artifact))

buildAnimation(join(browser, "dist"), { declarations: false })
