import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"

const experiment = "experiments/semiotic-4/"

export function nativeInput(kind, path) {
  if (!["downloads", "mcp"].includes(kind)) throw Error("Unknown native delivery job")
  // The downloadable server integration and container both build the v3 library and MCP.
  if (/^(?:src|spec|ai|server)\//.test(path) ||
      /^(?:package(?:-lock)?\.json|\.npmrc|\.node-version|tsconfig[^/]*\.json|LICENSE|\.gitattributes|\.gitignore)$/.test(path) ||
      /^scripts\/(?:lib\/|build[^/]*\.mjs$|check-entry-graph-size\.mjs$|generate-ai-surface-manifest\.mjs$)/.test(path) ||
      /^(?:\.cargo|experiments\/\.cargo)\//.test(path) ||
      path === ".github/workflows/semiotic-4-native-scope.yml" ||
      path === experiment + "tooling/native-scope.mjs") return true

  if (path.startsWith(experiment)) {
    const file = path.slice(experiment.length)
    if (/^(?:crates|contracts|\.cargo)\//.test(file) ||
        /^(?:Cargo\.(?:toml|lock)|rust-toolchain\.toml)$/.test(file) ||
        file === "packages/browser/src/worker-policy.ts" || file.startsWith("packages/communication/")) return true
    if (kind === "downloads") return /^(?:bindings|examples|fixtures|packages|scripts|tooling)\//.test(file) ||
      /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.node-version|tsconfig[^/]*\.json)$/.test(file)
    return /^(?:xtask|tooling\/xtask)\//.test(file)
  }

  if (kind === "downloads") return path === ".github/workflows/semiotic-4-delivery.yml" ||
    path === "scripts/mcp-bundle-freshness.test.mjs" ||
    /^(?:vitest|vite)\.config\.[^.]+$/.test(path)
  return path === ".github/workflows/semiotic-4-container.yml" ||
    path === ".dockerignore" || path.startsWith("deploy/v4-native/") ||
    path === "deploy/cloud-run-nightly/prepare-runtime-manifest.mjs"
}

export function requiredForPr(kind, base, head) {
  if (![base, head].every(sha => /^[a-f0-9]{40}$/.test(sha))) throw Error("Expected exact base and head SHAs")
  if (!["downloads", "mcp"].includes(kind)) throw Error("Unknown native delivery job")
  const paths = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base + "..." + head],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  return paths.split("\0").some(path => nativeInput(kind, path))
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(requiredForPr(...process.argv.slice(2)))
}
