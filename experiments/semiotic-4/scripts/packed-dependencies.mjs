import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"

/**
 * The packages a packed package needs installed with it: each one its
 * manifest depends on, as the tarball packed into the same folder. The
 * experiment publishes nothing, so an install names every tarball. npm then
 * finds each dependency among them and asks no registry.
 */
export function packedDependencies(tarball) {
  const manifest = JSON.parse(execFileSync("tar", ["-xOzf", resolve(tarball), "package/package.json"], { encoding: "utf8" }))
  return Object.entries(manifest.dependencies ?? {}).map(([name, version]) => {
    const file = join(dirname(resolve(tarball)), name.replace(/^@/, "").replace("/", "-") + "-" + version + ".tgz")
    if (!existsSync(file)) throw new Error(basename(tarball) + " depends on " + name + ". Pack it into the same folder: " + file)
    return { name, file }
  })
}

/** Each tarball of a list and the tarballs they depend on, once each, in a stable order. */
export function withDependencies(tarballs) {
  const all = new Set()
  for (const tarball of tarballs.filter(Boolean).map(path => resolve(path))) {
    all.add(tarball)
    for (const { file } of packedDependencies(tarball)) all.add(file)
  }
  return [...all]
}

/** The same dependencies as entries of a manifest: each package name with its tarball as a `file:` source. */
export function dependencySpecs(...tarballs) {
  return Object.fromEntries(tarballs.filter(Boolean).flatMap(tarball =>
    packedDependencies(tarball).map(({ name, file }) => [name, "file:" + file])))
}
