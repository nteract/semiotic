// A declaration-only extension can ship without claiming an improvement to a
// solver. Compare every pre-existing byte and permit only the listed suffix.
const modules: Record<string, string[]> = {
  "chart-core/src/lib.rs": [
    '#[cfg(feature = "wire")]\npub mod semantic;',
    "pub mod interaction;"
  ],
  "static/src/lib.rs": ["pub mod semantic;", "pub mod interaction;"],
  "static-wasm/src/lib.rs": ["mod semantic;", "mod interaction;"]
}
export function extensionOnly(file: string, before: string, after: string) {
  if (
    !Object.hasOwn(modules, file) ||
    !before.endsWith("}\n") ||
    !after.startsWith(before)
  )
    return false
  let extra = after.slice(before.length).trim()
  const allowed = new Set(modules[file])
  if (!extra) return false
  while (extra) {
    const declaration = [...allowed].find(
      (value) => extra === value || extra.startsWith(value + "\n")
    )
    if (!declaration || before.includes("\n" + declaration + "\n")) return false
    allowed.delete(declaration)
    extra = extra.slice(declaration.length).trim()
  }
  return true
}
export function hasExtensionBoundary(file: string) {
  return Object.hasOwn(modules, file)
}
