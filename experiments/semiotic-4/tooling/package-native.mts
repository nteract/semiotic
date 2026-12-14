/** Build an installable local-notebook wheel and offline runtime archive from the current release binaries. */
import { packDeliveryPackages } from "./native-packages.mts"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const out = resolve(process.argv[2] || join(root, "target/native-delivery"))
const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch as "x64" | "arm64"]
if (!arch || !["linux", "darwin"].includes(process.platform)) throw Error("Supported native platforms are macOS and Linux x64/arm64")
const localId = process.platform === "darwin" ? `macosx_14_0_${arch === "aarch64" ? "arm64" : arch}` : "linux_" + arch
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim()
const repo = join(root, "../..")
const dirty = () => execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" }).length !== 0
const sourceDirty = dirty()
if (process.env.GITHUB_ACTIONS === "true" && sourceDirty)
  throw new Error("Release CI requires a clean checkout before packaging")
const version = "0.0.0+g" + commit.slice(0, 12) + (sourceDirty ? ".dirty" : "")
const wheelName = `semiotic_native-${version}-py3-none-${localId}.whl`
const artifactName = `semiotic4-${process.platform}-${arch}.tar.gz`
const license = join(root, "../../LICENSE")
const target = process.env.CARGO_TARGET_DIR ? resolve(root, process.env.CARGO_TARGET_DIR) : join(root, "target")
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(join(out, ".pack-"))
const bundle = join(temp, "semiotic4")
const wheel = join(temp, "wheel")
const hash = (data: Buffer, format: "hex" | "base64url") => createHash("sha256").update(data).digest(format)

function files(dir: string, base = ""): string[] {
  return readdirSync(join(dir, base), { withFileTypes: true }).flatMap(file => {
    const name = base ? base + "/" + file.name : file.name
    return file.isDirectory() ? files(dir, name) : [name]
  }).sort()
}
try {
  const info = `semiotic_native-${version}.dist-info`
  for (const dir of [join(bundle, "bin"), join(bundle, "snapshot"), join(wheel, "semiotic_native/bin"), join(wheel, info, "licenses")])
    mkdirSync(dir, { recursive: true })
  for (const name of ["semiotic4-static", "semiotic4-scatter", "semiotic4-network"]) {
    const binary = join(target, "release", name)
    for (const dest of [join(bundle, "bin", name), join(wheel, "semiotic_native/bin", name)]) {
      cpSync(binary, dest)
      chmodSync(dest, 0o755)
    }
  }
  cpSync(join(root, "bindings/python/semiotic_native/__init__.py"), join(wheel, "semiotic_native/__init__.py"))
  cpSync(license, join(wheel, info, "licenses/LICENSE"))
  writeFileSync(join(wheel, info, "METADATA"), `Metadata-Version: 2.1\nName: semiotic-native\nVersion: ${version}\nSummary: Local Semiotic native chart rendering for notebook displays\nRequires-Python: >=3.8\nLicense: Apache-2.0\n\n`)
  writeFileSync(join(wheel, info, "WHEEL"), `Wheel-Version: 1.0\nGenerator: semiotic-native\nRoot-Is-Purelib: false\nTag: py3-none-${localId}\n`)
  const records = files(wheel).map(name => {
    const data = readFileSync(join(wheel, name))
    return [name, "sha256=" + hash(data, "base64url"), data.length].join(",")
  })
  writeFileSync(join(wheel, info, "RECORD"), [...records, info + "/RECORD,,"].join("\n") + "\n")
  execFileSync("zip", ["-q", "-X", join(temp, wheelName), ...files(wheel)], { cwd: wheel })

  packDeliveryPackages(root, temp, join(bundle, "packages"))
  const esbuild = createRequire(import.meta.url)("esbuild")
  esbuild.buildSync({ entryPoints: [join(root, "bindings/snapshot-embed.ts")], outfile: join(bundle, "snapshot/player.js"),
    bundle: true, platform: "browser", target: "es2020", format: "iife", minify: true, legalComments: "none" })
  cpSync(join(root, "tooling/embed-snapshot.mjs"), join(bundle, "bin/embed-snapshot.mjs"))
  cpSync(join(root, "packages/static-host/dist/semiotic_static_wasm.wasm"), join(bundle, "semiotic_static_wasm.wasm"))
  cpSync(license, join(bundle, "LICENSE"))
  cpSync(join(root, "contracts/native-delivery.md"), join(bundle, "README.md"))
  const source = JSON.parse(readFileSync(join(root, "examples/snapshot-compile.json"), "utf8"))
  const example = execFileSync(join(bundle, "bin/semiotic4-scatter"), ["compile"], {
    input: JSON.stringify({ ...source, spatialNavigation: true })
  })
  writeFileSync(join(bundle, "snapshot/example.json"), example)
  execFileSync(process.execPath, [join(bundle, "bin/embed-snapshot.mjs"), join(bundle, "snapshot/example.json"), join(bundle, "snapshot/example.html")])
  if (!sourceDirty && dirty()) throw new Error("Packaging modified the release checkout")
  writeFileSync(join(bundle, "build.json"), JSON.stringify({ version, commit, sourceDirty, platform: process.platform, arch, wheel: wheelName }, null, 2) + "\n")
  execFileSync("tar", ["-czf", join(temp, artifactName), "-C", temp, "semiotic4"])
  const checksum = [artifactName, wheelName].map(name => hash(readFileSync(join(temp, name)), "hex") + "  " + name)
  writeFileSync(join(temp, "SHA256SUMS"), checksum.join("\n") + "\n")
  for (const name of [artifactName, wheelName, "SHA256SUMS"]) renameSync(join(temp, name), join(out, name))
  console.log(out, artifactName, wheelName)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
