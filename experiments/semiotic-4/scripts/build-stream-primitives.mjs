import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const cwd = fileURLToPath(new URL("../", import.meta.url))
const pkg = join(cwd, "packages", "stream-primitives")
const dist = join(pkg, "dist")
mkdirSync(dist, { recursive: true })
const run = (command, args) => execFileSync(command, args, { cwd, stdio: "inherit" })
run("tsc", ["-p", join(pkg, "tsconfig.json")])
for (const name of ["engine.mjs", "transaction.mjs", "transaction.d.mts", "attachment.mjs", "attachment.d.mts"]) {
  copyFileSync(join(cwd, "packages/layout-feed", name), join(dist, name))
}
for (const name of ["retention", "linked"]) {
  for (const suffix of [".mjs", ".d.mts"]) copyFileSync(join(pkg, name + suffix), join(dist, name + suffix))
}
const target = "wasm32-unknown-unknown"
run("cargo", ["build", "--locked", "--release", "--target", target, "-p", "semiotic-retention", "--example", "retention_owner"])
const meta = JSON.parse(execFileSync("cargo", ["metadata", "--locked", "--no-deps", "--format-version", "1"], { cwd }))
copyFileSync(join(meta.target_directory, target, "release/examples/retention_owner.wasm"), join(dist, "retention.wasm"))
