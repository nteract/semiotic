import { execFileSync } from "node:child_process"
import { rmSync } from "node:fs"
import { fileURLToPath } from "node:url"

const pkg = new URL("../packages/snapshot/", import.meta.url)
// A repeated build must contain only the modules reachable by the sealed player.
rmSync(new URL("dist/", pkg), { recursive: true, force: true })
execFileSync("tsc", ["-p", "tsconfig.json"], { cwd: fileURLToPath(pkg), stdio: "inherit" })
