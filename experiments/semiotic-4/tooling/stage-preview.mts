/** Collect tested, commit-matched downloads for a public preview release. */
import { archiveName, deliveryPackages } from "./native-packages.mts"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const [sha, destination] = process.argv.slice(2)
assert(
  /^[a-f0-9]{40}$/.test(sha ?? "") && destination,
  "stage-preview requires a full source SHA and an output directory"
)
const repo = "nteract/semiotic"
const branch = "experiment/semiotic-4-rust-lean"
const outputs = resolve(destination)
await mkdir(outputs, { recursive: true })
assert.equal(
  (await readdir(outputs)).length,
  0,
  "Use an empty output directory"
)
const temp = await mkdtemp(join(tmpdir(), "semiotic4-preview-"))
const gh = (args: string[]) =>
  execFileSync("gh", [...args, "--repo", repo], { encoding: "utf8" })
const digest = async (file: string) => {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest("hex")
}

async function download(workflow: string, names: string[]) {
  const runs = JSON.parse(
    gh([
      "run",
      "list",
      "--branch",
      branch,
      "--commit",
      sha,
      "--event",
      "push",
      "--json",
      "workflowName,headSha,status,conclusion,databaseId"
    ])
  )
  const run = runs.find(
    (r: {
      workflowName: string
      headSha: string
      status: string
      conclusion: string
    }) =>
      r.workflowName === workflow &&
      r.headSha === sha &&
      r.status === "completed" &&
      r.conclusion === "success"
  )
  assert(
    run,
    "Expected a successful protected push for " + workflow + " at " + sha
  )
  for (const name of names) {
    gh([
      "run",
      "download",
      String(run.databaseId),
      "--name",
      name,
      "--dir",
      join(temp, name)
    ])
  }
  console.log("https://github.com/" + repo + "/actions/runs/" + run.databaseId)
}

async function checked(dir: string, name: string, manifest: string) {
  const lines = (await readFile(join(dir, manifest), "utf8"))
    .trim()
    .split(/\r?\n/)
  const expected = lines.find((line) => line.slice(66) === name)?.slice(0, 64)
  assert(
    expected && /^[a-f0-9]{64}$/.test(expected),
    "Missing checksum for " + name
  )
  assert.equal(await digest(join(dir, name)), expected, name)
}

const assets = join(temp, "assets")
try {
  await mkdir(assets)
  const linux = "semiotic4-native-ubuntu-24.04"
  const mac = "semiotic4-native-macos-15"
  const image = "semiotic4-mcp-linux-amd64"
  await download("Semiotic 4 native downloads", [linux, mac])
  await download("Semiotic 4 native MCP container", [image])
  for (const [artifact, platform, arch] of [
    [linux, "linux", "x86_64"],
    [mac, "darwin", "aarch64"]
  ]) {
    const dir = join(temp, artifact)
    const name = "semiotic4-" + platform + "-" + arch + ".tar.gz"
    await checked(dir, name, "SHA256SUMS")
    const entry = (path: string) =>
      execFileSync("tar", ["-xzOf", join(dir, name), "semiotic4/" + path], {
        maxBuffer: 16 * 1024 * 1024
      })
    const build = JSON.parse(entry("build.json").toString())
    assert.equal(build.commit, sha)
    assert.equal(build.sourceDirty, false, "Expected a clean release checkout")
    assert.equal(build.arch, arch)
    assert.equal(build.platform, platform)
    const tag = platform === "darwin" ? "macosx_14_0_arm64" : "linux_x86_64"
    assert.equal(
      build.wheel,
      "semiotic_native-0.0.0+g" + sha.slice(0, 12) + "-py3-none-" + tag + ".whl"
    )
    await checked(dir, build.wheel, "SHA256SUMS")
    await copyFile(join(dir, name), join(assets, name))
    await copyFile(join(dir, build.wheel), join(assets, build.wheel))
    if (platform === "linux") {
      for (const name of deliveryPackages) {
        const archive = archiveName(name)
        await writeFile(join(assets, archive), entry("packages/" + archive))
      }
      await writeFile(
        join(assets, "semiotic4-snapshot.html"),
        entry("snapshot/example.html")
      )
      await writeFile(
        join(assets, "semiotic_static_wasm.wasm"),
        entry("semiotic_static_wasm.wasm")
      )
    }
  }
  const archive = image + ".tar.gz"
  await checked(join(temp, image), archive, image + ".sha256")
  await copyFile(join(temp, image, archive), join(assets, archive))
  const names = (await readdir(assets)).sort()
  const sums = await Promise.all(
    names.map(async (name) => (await digest(join(assets, name))) + "  " + name)
  )
  await writeFile(join(assets, "SHA256SUMS"), sums.join("\n") + "\n")
  for (const name of [...names, "SHA256SUMS"])
    await copyFile(join(assets, name), join(outputs, name))
  console.log(outputs)
} finally {
  await rm(temp, { recursive: true, force: true })
}
