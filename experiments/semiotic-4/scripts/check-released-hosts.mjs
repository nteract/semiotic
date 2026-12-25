import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { withDependencies } from "./packed-dependencies.mjs"

// Both releases reported 0.0.0-experiment. Pin the actual published tarballs
// independently of the checkout and never substitute a locally rebuilt host.
const releases = [
  ["8cb6f1bb95d0f94b9eb48430e917aec165561a7f", "bdafb92d614e812724570d2354f629a871eed060f1447967bfa25f54d959643a"],
  ["2e1b5e30b77e2e7d9762f98214b8b7b430ca4605", "a69dd063b546e292e21293ad51764107a021d69e944c225d983e6588fabbee4c"]
]
const [converter, host, ...local] = process.argv.slice(2)
if (!host || (local.length && local.length !== releases.length)) {
  throw Error("Usage: check-released-hosts.mjs <migrate.tgz> <static-host.tgz> [<8cb6f1b.tgz> <2e1b5e3.tgz>]")
}

const work = await mkdtemp(join(tmpdir(), "semiotic-host-compat-"))
try {
  for (const [i, [commit, digest]] of releases.entries()) {
    const cwd = join(work, commit)
    await mkdir(cwd)
    const archive = join(cwd, "semiotic4-static-host.tgz")
    if (local.length) await copyFile(local[i], archive)
    else execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--retry", "3",
      "--output", archive, "https://github.com/nteract/semiotic/releases/download/semiotic4-preview-" + commit + "/semiotic4-static-host.tgz"])
    assert.equal(createHash("sha256").update(await readFile(archive)).digest("hex"), digest, commit)
    await writeFile(join(cwd, "package.json"), '{"name":"released-consumer","private":true,"type":"module"}')
    await copyFile(new URL("./released-host-consumer.mjs", import.meta.url), join(cwd, "consumer.mjs"))
    const npm = (command, ...args) => execFileSync("npm", [command, "--offline", "--ignore-scripts", "--no-audit",
      "--no-fund", "--package-lock=true", ...args], { cwd })
    const render = mode => JSON.parse(execFileSync(process.execPath, ["consumer.mjs", mode], { cwd, encoding: "utf8" }))
    npm("install", resolve(converter), archive)
    const before = render("published")
    npm("install", ...withDependencies([host]))
    assert.deepEqual(render("both"), before)
    npm("uninstall", "@semiotic-experiment/static-host")
    npm("ci")
    assert.deepEqual(render("current"), before)
    console.log(commit.slice(0, 7) + " passed released WASM, coexistence, the recorded wire on the released host and converted readings after removal")
  }
} finally { await rm(work, { recursive: true, force: true }) }
