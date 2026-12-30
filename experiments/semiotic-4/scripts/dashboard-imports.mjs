import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { reactToolchain } from "./build-framework-consumer.mjs"
import { withDependencies } from "./packed-dependencies.mjs"

// Neither a full app nor skipLibCheck should mask an accidental dependency.
export async function checkDashboardImports(work, packs) {
  for (const entry of ["migrate", "static", "scatter"]) {
    const cwd = join(work, "only-" + entry)
    await mkdir(cwd)
    await writeFile(join(cwd, "package.json"), '{"private":true,"type":"module"}')
    const convert = entry === "migrate"
    const inputs = convert ? [packs.migrate] : [packs.react, ...withDependencies([packs[entry + "-host"]]),
      "react@" + reactToolchain.react, "@types/react@" + reactToolchain["@types/react"]]
    execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--omit=peer",
      "--package-lock=false", ...inputs], { cwd })
    const pkg = join(cwd, "node_modules/@semiotic", convert ? "migrate" : "react")
    const manifest = JSON.parse(await readFile(join(pkg, "package.json")))
    if (convert) {
      assert.deepEqual(manifest.dependencies ?? {}, {})
      assert.deepEqual(manifest.peerDependencies ?? {}, {})
      const source = await readFile(join(pkg, manifest.exports["./v3"].import), "utf8")
      assert.doesNotMatch(source, /\.wasm\b|from ["']react["']/)
    } else {
      assert.equal(manifest.exports["./v3"], undefined)
      assert.equal(manifest.peerDependencies["@semiotic/migrate"], undefined)
      assert.equal(manifest.peerDependenciesMeta?.["@semiotic/migrate"], undefined)
    }
    const specifier = convert ? "@semiotic/migrate/v3" : "@semiotic/react/" + entry
    const member = convert ? "fromV3Chart" : entry === "static" ? "StaticChart" : "Scatterplot"
    await writeFile(join(cwd, "entry.mts"), 'import { ' + member + ' } from "' + specifier + '"\nexport { ' + member + ' }\n' + (convert ? `
      const data = [{ id: "r", category: "A", value: 1, x: 1, y: 2 }]
      fromV3Chart("BoxPlot", { data }).data.groups[0].samples[0].value
      fromV3Chart("ViolinPlot", { data }).data.orientation
      fromV3Chart("Histogram", { data }).source.x.categories
      fromV3Chart("Heatmap", { data }).view.x.categories
      fromV3Chart("ConnectedScatterplot", { data }).rows[0].id
    ` : ""))
    execFileSync("tsc", ["--strict", "--target", "es2022", "--module", "nodenext", "--noEmit", "entry.mts"],
      { cwd, stdio: "inherit" })
    const absent = convert ? ["react", "@semiotic/static-host", "@semiotic/scatter-host"]
      : ["@semiotic/migrate/v3", entry === "static" ? "@semiotic/scatter-host" : "@semiotic/static-host"]
    execFileSync(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict"
      const entry = await import("${specifier}")
      assert.equal(typeof entry.${member}, "function")
      for (const name of process.argv.slice(1)) assert.throws(() => import.meta.resolve(name), { code: "ERR_MODULE_NOT_FOUND" })
    `, ...absent], { cwd, stdio: "inherit" })
  }
}
