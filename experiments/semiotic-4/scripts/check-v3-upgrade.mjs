import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { checkDashboardImports } from "./dashboard-imports.mjs"
import { packDashboard } from "./dashboard-packages.mjs"
import { packPackage, reactToolchain } from "./build-framework-consumer.mjs"
import { withDependencies } from "./packed-dependencies.mjs"

// Keep the same app and lockfile throughout. Each build starts a new process
// so cached modules cannot mask an import left behind after removing v3.
const args = process.argv.slice(2)
const named = args[0] === "--packages"
if (named) args.shift()
const names = ["react", "migrate", "static-host", "scatter-host"]
const count = named ? names.length : 3
const inputs = args.splice(0, count).map(path => resolve(path))
const [flag, output] = args
if (inputs.length !== count || (args.length && (args.length !== 2 || flag !== "--out" || !output))) {
  throw Error("Usage: check-v3-upgrade.mjs [<scatter-react> <static-host> <scatter-host> | --packages <react> <migrate> <static-host> <scatter-host>] [--out <new-directory>]")
}
const work = await mkdtemp(join(tmpdir(), "semiotic4-upgrade-"))
const probe = fileURLToPath(new URL("./check-v3-profile.mjs", import.meta.url))
const dashboard = fileURLToPath(new URL("./check-upgrade-dashboard.mjs", import.meta.url))
const examples = new URL("../examples/", import.meta.url)
const env = { ...process.env, SEMIOTIC4_STATIC_BIN: process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static",
  SEMIOTIC4_SCATTER_BIN: process.env.SEMIOTIC4_SCATTER_BIN ?? "semiotic4-scatter" }

// Simulate an out-of-step release in a separate installation. Optional peers
// can be dropped during resolution, so check the actual installed tree.
async function checkSkew(cwd, adapter) {
  const skew = join(work, "skew")
  const peers = ["static-host", "scatter-host"].map(name => "@semiotic/" + name)
  const mismatches = []
  for (const name of peers) {
    const source = join(work, name)
    await mkdir(source, { recursive: true })
    const pkg = JSON.parse(await readFile(join(cwd, "node_modules", name, "package.json"), "utf8"))
    assert.equal(pkg.name, name)
    await writeFile(join(source, "package.json"), JSON.stringify({ name, version: "0.0.0-skew" }))
    mismatches.push(packPackage(source, work))
  }
  await mkdir(skew)
  await writeFile(join(skew, "package.json"), JSON.stringify({ name: "skew", private: true }))
  execFileSync("npm", ["install", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund",
    "react@" + reactToolchain.react, adapter, ...mismatches], { cwd: skew })
  const result = spawnSync("npm", ["ls", "--all", "--json"], { cwd: skew, encoding: "utf8" })
  assert.equal(result.status, 1, result.stderr)
  const installed = JSON.parse(result.stdout).dependencies["@semiotic/react"].dependencies
  for (const name of peers) {
    assert.equal(installed[name].version, "0.0.0-skew")
    assert.match(installed[name].invalid, /@semiotic\/react/)
  }
}

async function upgrade(packs, plain) {
  const cwd = join(work, plain ? "plain-app" : "react-app")
  const node = (...args) => execFileSync(process.execPath, args, { cwd, stdio: "inherit", env })
  const npm = (command, ...packages) => execFileSync("npm", [command, "--ignore-scripts", "--no-fund", "--no-audit",
    "--package-lock=true", "--save-exact", ...packages], { cwd, stdio: "inherit" })
  function checkApp() {
    execFileSync("npm", ["ls", "--all", "--json"], { cwd })
    node("convert.mjs")
    if (plain) node("plain-server.mjs")
    else node("check-v3-profile.mjs", "--dashboard")
    node(dashboard, ...(plain ? ["--plain"] : []))
  }

  await mkdir(cwd)
  await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "regional-upgrade", private: true, type: "module" }))
  await cp(new URL("regional-upgrade", examples), cwd, { recursive: true })
  if (!plain) {
    await copyFile(probe, join(cwd, "check-v3-profile.mjs"))
    for (const file of ["server.tsx", "client.tsx"]) {
      await copyFile(new URL("frameworks/react/" + file, examples), join(cwd, file))
    }
  }

  const tools = plain ? [] : Object.entries(reactToolchain).map(([name, version]) => name + "@" + version)
  npm("install", ...tools, "semiotic@3.15.2")
  node(probe, "--reference", cwd, "3.15.2")
  npm("install", "semiotic@3.15.3")
  node(probe, "--reference", cwd, "3.15.3")
  // The two hosts depend on the package they share. Its archive sits beside theirs.
  npm("install", packs.migrate, ...withDependencies([packs["static-host"], packs["scatter-host"]]), ...(plain ? [] : [packs.react]))
  node(probe, "--reference", cwd, "3.15.3")
  checkApp()
  if (!plain) await checkSkew(cwd, packs.react)
  npm("uninstall", "semiotic")
  npm("ci")
  node("--input-type=module", "-e", `
    import assert from "node:assert/strict"
    for (const name of process.argv.slice(1)) {
      assert.throws(() => import.meta.resolve(name), { code: "ERR_MODULE_NOT_FOUND" })
    }
  `, "semiotic", ...(plain ? ["react", "react-dom", "@semiotic/react/static"] : []))
  checkApp()
  return join(cwd, plain ? "plain" : "dist")
}

try {
  const packed = named ? Object.fromEntries(names.map((name, i) => [name, inputs[i]])) : await packDashboard(work, inputs)
  const packs = Object.fromEntries(names.map(name => [name, packed[name]]))
  // What is saved is every archive an install needs: the four named ones and what the hosts depend on.
  const archives = withDependencies(Object.values(packs))
  if (output && new Set(archives.map(path => basename(path))).size !== archives.length) {
    throw Error("Use distinct archive filenames for the packages")
  }
  await checkDashboardImports(work, packs)
  await copyFile(new URL("regional-orders.mjs", examples), join(work, "regional-orders.mjs"))
  const react = await upgrade(packs, false)
  const vanilla = await upgrade(packs, true)
  if (output) {
    await mkdir(output)
    await cp(react, output, { recursive: true })
    await cp(vanilla, join(output, "plain"), { recursive: true })
    await mkdir(join(output, "packages"))
    for (const path of archives) await copyFile(path, join(output, "packages", basename(path)))
  }
  console.log("Verified React and plain JavaScript upgrades, peer skew, coexistence and clean reinstall without v3.")
} finally {
  await rm(work, { recursive: true, force: true })
}
