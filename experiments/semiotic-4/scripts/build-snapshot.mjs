import { execFileSync } from "node:child_process"
import { rmSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { buildCore, vendorReachable } from "./vendor-core.mjs"

const pkg = new URL("../packages/snapshot/", import.meta.url)
const dist = fileURLToPath(new URL("dist/", pkg))
// A repeated build must contain only the modules reachable by the sealed player.
rmSync(dist, { recursive: true, force: true })
buildCore()
execFileSync("tsc", ["-p", "tsconfig.json"], { cwd: fileURLToPath(pkg), stdio: "inherit" })
vendorReachable(dist)
