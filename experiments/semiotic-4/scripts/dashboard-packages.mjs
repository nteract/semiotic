import { execFileSync } from "node:child_process"
import { copyFile, cp, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises"
import { dirname, join, sep } from "node:path"
import { packPackage } from "./build-framework-consumer.mjs"
import { withDependencies } from "./packed-dependencies.mjs"

const shared = "@semiotic-experiment/host-core/"
const declaration = path => !/\.[a-z]+$/.test(path) || /\.d\.m?ts$/.test(path)

/** Rewrite the name the hosts import their shared package by, in every module and declaration of a folder. */
async function renameShared(directory, to) {
  for (const file of await readdir(directory, { recursive: true })) {
    if (!/\.(?:m?js|d\.m?ts)$/.test(file)) continue
    const source = await readFile(join(directory, file), "utf8")
    if (source.includes(shared)) await writeFile(join(directory, file), source.replaceAll(shared, to))
  }
}

// Compile the standalone converter with only the declarations its public API uses.
// The CLI and plain JS exercises do not need a framework build to get it.
export async function packMigration(work, staticDist, destination = work) {
  const root = join(await realpath(work), "migrate")
  const types = join(root, "types")
  const source = new URL("../packages/dashboard/migrate/", import.meta.url)
  await mkdir(root)
  await copyFile(new URL("package.json", source), join(root, "package.json"))
  await copyFile(new URL("../../../LICENSE", import.meta.url), join(root, "LICENSE"))
  await cp(staticDist, types, { recursive: true, filter: declaration })
  // The static request types name the package the hosts share. The converter depends on no package, so it
  // carries the declarations it reads from there, beside the host's own.
  await cp(join(staticDist, "../../host-core/dist"), join(types, "shared"), { recursive: true, filter: declaration })
  await renameShared(types, "./shared/")
  const converter = await readFile(new URL("v3-profile.ts", source), "utf8")
  await writeFile(join(root, "v3-profile.ts"), converter.replace('"@semiotic-experiment/static-host"', '"./types/types.js"'))
  await writeFile(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2022", module: "NodeNext", strict: true, types: [],
      declaration: true, noEmitOnError: true, rootDir: ".", outDir: "dist" },
    files: ["v3-profile.ts"]
  }))
  const files = execFileSync("tsc", ["-p", "tsconfig.json", "--listFiles"], { cwd: root, encoding: "utf8" })
  if (!files.includes(join(types, "types.d.ts"))) throw Error("Converter must resolve the static request types")
  for (const file of files.split(/\r?\n/)) {
    if (!file.startsWith(types + sep)) continue
    const dest = join(root, "dist", file.slice(root.length + 1))
    await mkdir(dirname(dest), { recursive: true })
    await copyFile(file, dest)
  }
  return packPackage(root, destination)
}

export async function packDashboard(work, inputs) {
  const stage = join(work, "dashboard")
  const destination = join(stage, "packages")
  await mkdir(destination, { recursive: true })
  await writeFile(join(stage, "package.json"), '{"name":"dashboard-staging","private":true}')
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--omit=peer", "--package-lock=false", ...withDependencies(inputs)], { cwd: stage })
  const original = name => join(stage, "node_modules/@semiotic-experiment", name, "dist")
  const packs = { migrate: await packMigration(stage, original("static-host"), destination) }
  for (const name of ["host-core", "static-host", "scatter-host", "react"]) {
    const root = join(stage, name)
    const dist = join(root, "dist")
    await mkdir(dist, { recursive: true })
    await copyFile(new URL("../packages/dashboard/" + name + "/package.json", import.meta.url), join(root, "package.json"))
    await copyFile(new URL("../../../LICENSE", import.meta.url), join(root, "LICENSE"))
    if (name === "react") {
      const modules = ["index", "static", "framework-data", "framework-types", "request-key"]
      const files = modules.flatMap(module => [module + ".js", module + ".d.ts"])
      files.push("attachment.mjs", "attachment.d.mts")
      for (const file of files) {
        const source = await readFile(join(original("scatter-react"), file), "utf8")
        const output = source.replaceAll('"@semiotic-experiment/static-host"', '"@semiotic/static-host"')
          .replaceAll('"@semiotic-experiment/scatter-host/framework"', '"@semiotic/scatter-host/framework"')
        if (output.includes("@semiotic-experiment/")) throw Error("Unmapped experimental import in " + file)
        await writeFile(join(dist, file), output)
      }
    } else {
      await cp(original(name), dist, { recursive: true })
      await renameShared(dist, "@semiotic/host-core/")
    }
    packs[name] = packPackage(root, destination)
  }
  return packs
}
