import { chmodSync, copyFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const source = fileURLToPath(new URL("../packages/communication/", import.meta.url))
const dist = join(source, "dist")
mkdirSync(dist, { recursive: true })
const sources = readdirSync(source).filter(file => file === "frame-vocabulary.json" ||
  (/\.(mjs|d\.mts)$/.test(file) && !file.endsWith(".test.mjs")))
for (const file of readdirSync(dist)) {
  if (!sources.includes(file)) unlinkSync(join(dist, file))
}
for (const file of sources) copyFileSync(join(source, file), join(dist, file))
chmodSync(join(dist, "cli.mjs"), 0o755)
