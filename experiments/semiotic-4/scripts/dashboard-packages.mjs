import { execFileSync } from "node:child_process"
import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { packPackage } from "./build-framework-consumer.mjs"

// The preview and the original experiment use the same compiled implementation.
// Only the public specifiers differ. Keep the original tarballs intact for old consumers.
export async function packDashboard(work, inputs) {
  const stage = join(work, "dashboard")
  const destination = join(stage, "packages")
  await mkdir(destination, { recursive: true })
  await writeFile(join(stage, "package.json"), '{"name":"dashboard-staging","private":true}')
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--omit=peer", "--package-lock=false", ...inputs], { cwd: stage })
  const original = name => join(stage, "node_modules/@semiotic-experiment", name, "dist")
  const packs = {}
  for (const name of ["static-host", "scatter-host", "migrate", "react"]) {
    const root = join(stage, name)
    const dist = join(root, "dist")
    await mkdir(dist, { recursive: true })
    await copyFile(new URL("../packages/dashboard/" + name + "/package.json", import.meta.url), join(root, "package.json"))
    await copyFile(new URL("../../../LICENSE", import.meta.url), join(root, "LICENSE"))
    if (name === "react" || name === "migrate") {
      const modules = name === "react" ? ["index", "static", "v3", "framework-data", "framework-types", "request-key"] : ["v3-profile"]
      const files = modules.flatMap(module => [module + ".js", module + ".d.ts"])
      if (name === "react") files.push("attachment.mjs", "attachment.d.mts")
      for (const file of files) {
        const source = await readFile(join(original("scatter-react"), file), "utf8")
        const output = source.replaceAll('"./v3-profile.js"', '"@semiotic/migrate/v3"')
          .replaceAll('"@semiotic-experiment/static-host"', name === "migrate" ? '"./types/types.js"' : '"@semiotic/static-host"')
          .replaceAll('"@semiotic-experiment/scatter-host/framework"', '"@semiotic/scatter-host/framework"')
        if (output.includes("@semiotic-experiment/")) throw Error("Unmapped experimental import in " + file)
        await writeFile(join(dist, file), output)
      }
      if (name === "migrate") {
        // Consumers can type-check the converter without React or either engine.
        await cp(original("static-host"), join(dist, "types"), { recursive: true,
          filter: (path) => !/\.[a-z]+$/.test(path) || /\.d\.m?ts$/.test(path) })
      }
    } else await cp(original(name), dist, { recursive: true })
    packs[name] = packPackage(root, destination)
  }
  return packs
}
