import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { packPackage, reactToolchain } from "./build-framework-consumer.mjs"

// Keep the same app and lockfile throughout. Each build starts a new process
// so cached modules cannot mask an import left behind after removing v3.
const [adapter, staticHost, scatterHost, flag, output, ...extra] = process.argv.slice(2)
if (!scatterHost || extra.length || (flag !== undefined && (flag !== "--out" || !output))) {
  throw Error("Usage: node scripts/check-v3-upgrade.mjs <scatter-react.tgz> <static-host.tgz> <scatter-host.tgz> [--out <new-directory>]")
}
const packs = [adapter, staticHost, scatterHost].map(path => resolve(path))
const work = await mkdtemp(join(tmpdir(), "semiotic4-upgrade-"))
const cwd = join(work, "app")
const probe = fileURLToPath(new URL("./check-v3-profile.mjs", import.meta.url))
const dashboard = fileURLToPath(new URL("./check-upgrade-dashboard.mjs", import.meta.url))
const examples = new URL("../examples/", import.meta.url)
const env = { ...process.env, SEMIOTIC4_STATIC_BIN: process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static",
  SEMIOTIC4_SCATTER_BIN: process.env.SEMIOTIC4_SCATTER_BIN ?? "semiotic4-scatter" }
const node = (...args) => execFileSync(process.execPath, args, { cwd, stdio: "inherit", env })
const npm = (command, ...packages) => execFileSync("npm", [command, "--ignore-scripts", "--no-fund", "--no-audit",
  "--package-lock=true", "--save-exact", ...packages], { cwd, stdio: "inherit" })

// Simulate an out-of-step release in a separate installation. Optional peers
// can be dropped during resolution, so check the actual installed tree.
async function checkSkew() {
  const skew = join(work, "skew")
  const host = "@semiotic-experiment/static-host"
  const source = join(work, "host")
  await cp(join(cwd, "node_modules", host), source, { recursive: true })
  const manifest = join(source, "package.json")
  const pkg = JSON.parse(await readFile(manifest, "utf8"))
  await writeFile(manifest, JSON.stringify({ ...pkg, version: "0.0.0-skew" }))
  await mkdir(skew)
  await writeFile(join(skew, "package.json"), JSON.stringify({ name: "skew", private: true }))
  execFileSync("npm", ["install", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund",
    "react@" + reactToolchain.react, packs[0], packPackage(source, work)], { cwd: skew })
  const result = spawnSync("npm", ["ls", "--all", "--json"], { cwd: skew, encoding: "utf8" })
  assert.equal(result.status, 1, result.stderr)
  const peer = JSON.parse(result.stdout).dependencies["@semiotic-experiment/scatter-react"].dependencies[host]
  assert.equal(peer.version, "0.0.0-skew")
  assert.match(peer.invalid, /@semiotic-experiment\/scatter-react/)
}

function checkApp() {
  execFileSync("npm", ["ls", "--all", "--json"], { cwd })
  node("check-v3-profile.mjs")
  node("convert.mjs")
  node(dashboard)
}

try {
  await mkdir(cwd)
  await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "regional-upgrade", private: true, type: "module" }))
  await copyFile(probe, join(cwd, "check-v3-profile.mjs"))
  await copyFile(new URL("regional-orders.mjs", examples), join(work, "regional-orders.mjs"))
  await cp(new URL("regional-upgrade", examples), cwd, { recursive: true })
  for (const file of ["server.tsx", "client.tsx"]) {
    await copyFile(new URL("frameworks/react/" + file, examples), join(cwd, file))
  }
  npm("install", ...Object.entries(reactToolchain).map(([name, version]) => name + "@" + version), "semiotic@3.15.2")
  node(probe, "--reference", cwd, "3.15.2")
  npm("install", "semiotic@3.15.3")
  node(probe, "--reference", cwd, "3.15.3")
  npm("install", ...packs)
  node(probe, "--reference", cwd, "3.15.3")
  checkApp()
  await checkSkew()
  npm("uninstall", "semiotic")
  npm("ci")
  node("-e", 'require("node:assert/strict").throws(() => require.resolve("semiotic"), { code: "MODULE_NOT_FOUND" })')
  checkApp()
  if (output) {
    await mkdir(output)
    await cp(join(cwd, "dist"), output, { recursive: true })
  }
  console.log("Verified the regional React upgrade, peer skew, coexistence and clean reinstall without v3.")
} finally {
  await rm(work, { recursive: true, force: true })
}
