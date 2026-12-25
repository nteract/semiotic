// Run after the ordinary upgrade has populated the npm cache. Repack only
// disposable copies and run the same consumers against a staggered version set.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const [directory] = process.argv.slice(2)
assert.ok(directory, "Pass the regional-upgrade/packages directory")
const root = resolve(directory)
const entries = {
  "host-core": ["./*.js", "./motion.wasm"],
  "static-host": [".", "./engine.wasm"],
  "scatter-host": [".", "./engine.wasm", "./framework"],
  react: ["./scatter", "./static"],
  migrate: ["./v3"]
}
const names = Object.keys(entries)
const source = "4.0.0-preview.1"
const old = names.map(name => join(root, "semiotic-" + name + "-" + source + ".tgz"))
assert.deepEqual((await readdir(root)).filter(file => file.endsWith(".tgz")).map(file => join(root, file)).sort(),
  [...old].sort(), "Expected exactly the five private preview archives")

const work = await mkdtemp(join(tmpdir(), "semiotic4-dashboard-versions-"))
const env = { ...process.env, npm_config_offline: "true", npm_config_ignore_scripts: "true" }
try {
  await writeFile(join(work, "package.json"), '{"private":true}')
  execFileSync("npm", ["install", "--omit=peer", "--no-audit", "--no-fund", ...old], { cwd: work, env })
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
    "--packages", ...inputs(next), "--from", ...inputs(old)], { env, stdio: "inherit" })
  console.log("Verified private dashboard entries and temporary versions", versions.join(", "))
} finally {
  await rm(work, { recursive: true, force: true })
}
