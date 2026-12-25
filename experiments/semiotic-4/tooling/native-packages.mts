import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, renameSync } from "node:fs"
import { join } from "node:path"

export const deliveryPackages = ["snapshot", "host-core", "static-host", "stream-primitives", "communication"] as const
export type DeliveryPackage = typeof deliveryPackages[number]
export const archiveName = (name: DeliveryPackage) => `semiotic4-${name}.tgz`

/** The archives one package is installed from: its own, and one for each delivered package it depends on. */
export function archivesFor(root: string, name: DeliveryPackage) {
  const { dependencies = {} } = JSON.parse(readFileSync(join(root, "packages", name, "package.json"), "utf8")) as
    { dependencies?: Record<string, string> }
  return deliveryPackages.filter(other => other === name || "@semiotic-experiment/" + other in dependencies).map(archiveName)
}

/** Pack the actual manifest with release outputs and the license in a private staging directory. */
export function packDeliveryPackages(root: string, staging: string, destination: string) {
  mkdirSync(destination)
  for (const name of deliveryPackages) {
    const source = join(root, "packages", name)
    const cwd = join(staging, "npm", name)
    mkdirSync(cwd, { recursive: true })
    cpSync(join(source, "package.json"), join(cwd, "package.json"))
    cpSync(join(source, "dist"), join(cwd, "dist"), { recursive: true })
    cpSync(join(root, "../../LICENSE"), join(cwd, "LICENSE"))
    const output = execFileSync("npm", [
      "pack", "--ignore-scripts", "--offline", "--json", "--cache", join(staging, "cache"),
      "--pack-destination", destination
    ], { cwd, encoding: "utf8" })
    const [pkg] = JSON.parse(output)
    if (pkg.name !== "@semiotic-experiment/" + name || !pkg.files.some((file: { path: string }) => file.path === "LICENSE"))
      throw Error("Unexpected package contents for " + name)
    renameSync(join(destination, pkg.filename), join(destination, archiveName(name)))
  }
}
