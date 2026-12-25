// Run after the ordinary upgrade has populated the npm cache. Repack only
// disposable copies and run the same consumers against a staggered version set.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"

const [directory, flag, previous, ...extra] = process.argv.slice(2)
assert.ok(directory && !extra.length && (flag === undefined || (["--from", "--from-legacy"].includes(flag) && previous)),
  "Pass regional-upgrade/packages [--from|--from-legacy previous-upgrade/packages]")
const entries = {
  "host-core": ["./*.js", "./motion.wasm"],
  "static-host": [".", "./engine.wasm"],
  "scatter-host": [".", "./engine.wasm", "./framework"],
  react: ["./scatter", "./static"],
  migrate: ["./v3"]
}
const names = Object.keys(entries)
const source = "4.0.0-preview.1"
async function archives(path) {
  const root = resolve(path)
  const files = names.map(name => join(root, "semiotic-" + name + "-" + source + ".tgz"))
  assert.deepEqual((await readdir(root)).filter(file => file.endsWith(".tgz")).map(file => join(root, file)).sort(),
    [...files].sort(), "Expected exactly the five private preview archives")
  return files
}
const current = await archives(directory)
const old = previous ? await archives(previous) : current
if (previous) {
  // The two private builds share a version. Ignore tar headers, timestamps,
  // declarations and manifest renumbering when identifying a runtime change.
  function runtime(files, name) {
    const archive = files[names.indexOf(name)]
    const members = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split("\n")
      .filter(member => /^package\/dist\/.*\.(m?js|wasm)$/.test(member)).sort()
    assert.ok(members.length, "Missing runtime in " + name)
    return members.map(member => [member, execFileSync("tar", ["-xOzf", archive, member],
      { maxBuffer: 32 * 1024 ** 2 })])
  }
  const changed = names.filter(name => !isDeepStrictEqual(runtime(old, name), runtime(current, name)))
  assert.ok(changed.length, "No runtime changed across the supplied builds")
  console.log("Runtime changes in", changed.join(", "))
}

const work = await mkdtemp(join(tmpdir(), "semiotic4-dashboard-versions-"))
const env = { ...process.env, npm_config_offline: "true", npm_config_ignore_scripts: "true" }
try {
  await writeFile(join(work, "package.json"), '{"private":true}')
  execFileSync("npm", ["install", "--omit=peer", "--no-audit", "--no-fund", ...current], { cwd: work, env })
  const versions = names.map((_, index) => "4.0.0-preview." + (index + 2))
  const next = []
  for (const [i, name] of names.entries()) {
    const cwd = join(work, "node_modules/@semiotic", name)
    const file = join(cwd, "package.json")
    const pkg = JSON.parse(await readFile(file, "utf8"))
    assert.equal(pkg.name, "@semiotic/" + name)
    assert.equal(pkg.version, source)
    assert.equal(pkg.private, true)
    assert.equal(pkg.type, "module")
    assert.deepEqual(Object.keys(pkg.exports).sort(), entries[name])
    const host = name === "static-host" || name === "scatter-host"
    assert.deepEqual(pkg.dependencies ?? {}, host ? { "@semiotic/host-core": source } : {})
    assert.deepEqual(pkg.optionalDependencies ?? {}, {})
    const peer = ">=4.0.0-preview.1 <4.0.0"
    assert.deepEqual(pkg.peerDependencies ?? {}, name === "react" ? {
      react: "^19.3.0", "@semiotic/static-host": peer, "@semiotic/scatter-host": peer
    } : {})
    assert.deepEqual(pkg.peerDependenciesMeta ?? {}, name === "react" ? {
      "@semiotic/static-host": { optional: true }, "@semiotic/scatter-host": { optional: true }
    } : {})
    pkg.version = versions[i]
    if (host) pkg.dependencies["@semiotic/host-core"] = versions[names.indexOf("host-core")]
    await writeFile(file, JSON.stringify(pkg))
    const [pack] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", work], { cwd, env }))
    next.push(join(work, pack.filename))
  }
  const inputs = files => ["react", "migrate", "static-host", "scatter-host"].map(name => files[names.indexOf(name)])
  execFileSync(process.execPath, [fileURLToPath(new URL("./check-v3-upgrade.mjs", import.meta.url)),
    "--packages", ...inputs(next), flag ?? "--from", ...inputs(old)], { env, stdio: "inherit" })
  console.log("Verified private dashboard entries and temporary versions", versions.join(", "))
} finally {
  await rm(work, { recursive: true, force: true })
}
