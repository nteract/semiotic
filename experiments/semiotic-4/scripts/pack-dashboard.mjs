import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { packDashboard } from "./dashboard-packages.mjs"

const [react, statics, scatter, output, ...extra] = process.argv.slice(2)
if (!output || extra.length) {
  throw Error("Usage: pack-dashboard.mjs <scatter-react.tgz> <static-host.tgz> <scatter-host.tgz> <new-directory>")
}
const work = await mkdtemp(join(tmpdir(), "semiotic-dashboard-packs-"))
try {
  const packs = await packDashboard(work, [react, statics, scatter].map(path => resolve(path)))
  await mkdir(output)
  for (const file of Object.values(packs)) {
    await copyFile(file, join(output, basename(file)))
    console.log(basename(file))
  }
} finally { await rm(work, { recursive: true, force: true }) }
