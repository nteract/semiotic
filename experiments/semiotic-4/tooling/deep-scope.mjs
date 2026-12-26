// Which parts of the deep lane a pull request needs.
//
//   node tooling/deep-scope.mjs BASE_SHA HEAD_SHA
//
// prints `deep=true|false` and `docs=true|false`. The deep lane builds the
// engines, packs the hosts and mounts them in a browser. A pull request that
// changes anything those jobs build, run or are configured by needs it. One
// that only edits prose or graduation policy does not: the contributor checks
// and the graduation gate cover those on every pull request.
//
// The rule fails closed. A path under the experiment that this file does not
// recognise as prose or policy runs the lane.
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"

const experiment = "experiments/semiotic-4/"

/** True when a deep job builds, packs or runs this path, or is configured by it. */
export function runtimeInput(path) {
  if (path === ".github/workflows/semiotic-4.yml" || path === ".github/v4-browser-shell.sh" ||
      path === "scripts/check-playwright-version-alignment.mjs" || path === ".node-version" ||
      /^(?:\.cargo|experiments\/\.cargo)\//.test(path)) return true
  if (!path.startsWith(experiment)) return false
  const file = path.slice(experiment.length)
  // Prose is checked by the handbook job and the contributor checks.
  if (file.endsWith(".md")) return false
  // Graduation policy has its own required check, which reads it from the base.
  if (file.startsWith("graduation/")) return false
  return true
}

/** True when the handbook is built from this path. */
export function handbookInput(path) {
  return path === "ai/schema.json" || path.startsWith("docs/src/v4/") || path.startsWith(experiment + "contracts/") ||
    /^scripts\/lib\/(?:check-v4-runtime|v4-runtime-(?:build|renders))\.mjs$/.test(path) ||
    /^scripts\/(?:prepare-v4-docs\.mjs|package-v4-handbook\.mjs|check-v4-docs-[^/]+|lib\/v4-docs-[^/]+)$/.test(path) ||
    path === "vite.docs.config.mjs"
}

/** The deep lane always brings the handbook job with it. */
export function scope(paths) {
  const deep = paths.some(runtimeInput)
  return { deep, docs: deep || paths.some(handbookInput) }
}

export function scopeForPr(base, head) {
  if (![base, head].every(sha => /^[a-f0-9]{40}$/.test(sha ?? ""))) throw Error("Expected exact base and head SHAs")
  const paths = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base + "..." + head],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  return scope(paths.split("\0").filter(Boolean))
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { deep, docs } = scopeForPr(...process.argv.slice(2))
  console.log("deep=" + deep + "\ndocs=" + docs)
}
