// Run the downloaded author instructions with no checkout or installed app
// within reach. Rely on the cache populated by the upgrade exercise.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { cp, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = await mkdtemp(join(tmpdir(), "regional-author-"))
const env = { ...process.env, NODE_PATH: "", npm_config_offline: "true" }
delete env.SEMIOTIC4_STATIC_BIN
delete env.SEMIOTIC4_SCATTER_BIN
try {
  await cp(resolve(process.argv[2]), root, { recursive: true })
  for (const kind of ["react", "plain"]) {
    const cwd = join(root, kind)
    const npm = (...args) => execFileSync("npm", [...args, "--ignore-scripts", "--no-audit", "--no-fund"],
      { cwd, env, stdio: "inherit" })
    npm("install")
    const tree = () => JSON.parse(execFileSync("npm", ["ls", "--all", "--json"], { cwd, env }))
    assert.equal(tree().dependencies.semiotic.version, "3.15.3")
    npm("run", "build")
    const convert = () => JSON.parse(execFileSync(process.execPath, ["exercise.mjs"], { cwd, env }))
    const result = convert()
    assert.deepEqual(Object.fromEntries(result.rows.map(r => [r.category, r.value])), { North: 150, South: 154 })
    assert.equal(result.inputs.find(r => r.sourceId === "Gift").value, 0)
    assert.equal(result.inputs.find(r => r.sourceId === "Pending").omission, "missingValue")
    const refused = spawnSync(process.execPath, ["exercise.mjs", "--callback"], { cwd, env, encoding: "utf8" })
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /valueFormat: keep callbacks on the host/)
    assert.deepEqual(convert(), result, "Removing the callback must restore the same order ledger")
    npm("uninstall", "semiotic")
    npm("ci")
    const installed = tree()
    assert.doesNotMatch(JSON.stringify(installed), /"semiotic":/)
    const packages = ["host-core", "migrate", "scatter-host", "static-host"]
    if (kind === "react") packages.push("react")
    assert.deepEqual(Object.keys(installed.dependencies).filter(name => name.startsWith("@semiotic/")).sort(),
      packages.map(name => "@semiotic/" + name).sort())
    if (kind === "plain") assert.doesNotMatch(JSON.stringify(installed), /"(?:react|react-dom|@semiotic\/react)":/)
    assert.deepEqual(convert(), result, "Removing v3 must preserve the converted rows and trace")
    npm("run", "build")
  }
  const dist = join(root, "react/dist")
  await cp(join(root, "plain/plain"), join(dist, "plain"), { recursive: true })
  execFileSync(process.execPath, [fileURLToPath(new URL("check-upgrade-dashboard.mjs", import.meta.url)), "--artifact", dist],
    { env: process.env, stdio: "inherit" })
} finally {
  await rm(root, { recursive: true, force: true })
}
