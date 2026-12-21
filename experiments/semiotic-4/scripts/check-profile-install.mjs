import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

// Install only the data conversion entry's package. A React application can
// mask accidental imports of the renderer or a browser-only peer.
export async function checkProfileInstall(work, tarball) {
  const cwd = join(work, "profile-only")
  await mkdir(cwd)
  await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "profile-only", private: true }))
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--omit=peer", "--package-lock=false", tarball], { cwd })
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict"
    import { fromV3Chart, prepareV3Bars } from "@semiotic-experiment/scatter-react/v3-profile"
    assert.throws(() => import.meta.resolve("react"), { code: "ERR_MODULE_NOT_FOUND" })
    const plot = { width: 137, height: 100 }
    const rows = [{ id: "north", x: 1, y: 7 }, { id: "south", x: 2, y: 4 }]
    const line = fromV3Chart("LineChart", { data: rows }, { plot })
    assert.deepEqual(line.plot, plot)
    assert.deepEqual(line.rows.map(r => r.id), ["north", "south"])
    const bars = prepareV3Bars("BarChart", { data: rows, categoryAccessor: "id", valueAccessor: "y" },
      { plot, aggregate: "sum", trace: { revision: 0, unit: "USD", publishContributors: true } })
    assert.deepEqual(bars.trace.inputs.map(r => r.sourceId), ["north", "south"])
  `], { cwd, stdio: "inherit" })
}
