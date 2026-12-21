import { execFileSync } from "node:child_process"
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// Keep the same app, React version and node_modules throughout. Each check
// starts a new process so a cached module cannot mask a broken upgrade.
const packs = process.argv.slice(2).map(path => resolve(path))
if (packs.length !== 3) throw Error("Usage: node scripts/check-v3-upgrade.mjs <scatter-react.tgz> <static-host.tgz> <scatter-host.tgz>")
const cwd = await mkdtemp(join(tmpdir(), "semiotic4-upgrade-"))
const probe = fileURLToPath(new URL("./check-v3-profile.mjs", import.meta.url))
const env = { ...process.env, SEMIOTIC4_STATIC_BIN: process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static",
  SEMIOTIC4_SCATTER_BIN: process.env.SEMIOTIC4_SCATTER_BIN ?? "semiotic4-scatter" }
const node = (...args) => execFileSync(process.execPath, args, { cwd, stdio: "inherit", env })
const npm = (command, ...packages) => execFileSync("npm", [command, "--ignore-scripts", "--no-fund", "--no-audit",
  "--save-exact", "--package-lock=false", ...packages], { cwd, stdio: "inherit" })
try {
  await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "regional-upgrade", private: true }))
  await copyFile(probe, join(cwd, "check-v3-profile.mjs"))
  npm("install", "react@19.3.1", "react-dom@19.3.1", "semiotic@3.15.2")
  node(probe, "--reference", cwd, "3.15.2")
  npm("install", "semiotic@3.15.3")
  node(probe, "--reference", cwd, "3.15.3")
  npm("install", ...packs)
  node(probe, "--reference", cwd, "3.15.3")
  node("check-v3-profile.mjs")
  npm("uninstall", "semiotic")
  node("-e", 'require("node:assert/strict").throws(() => require.resolve("semiotic"), { code: "MODULE_NOT_FOUND" })')
  node("check-v3-profile.mjs")
  console.log("Verified the v3 React upgrade, side-by-side conversion and server rendering after removing v3.")
} finally {
  await rm(cwd, { recursive: true, force: true })
}
