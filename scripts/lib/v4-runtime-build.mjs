import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { build } from "esbuild"

// Preview toolchains live alongside the other experiment builds. Never install them in the library.
const versions = {
  vue: "3.5.46", svelte: "5.63.0", rxjs: "7.8.2", tslib: "2.8.1", typescript: "6.0.3", "@babel/core": "8.1.0",
  ...Object.fromEntries(["compiler", "compiler-cli", "core", "common", "platform-browser"].map(name => ["@angular/" + name, "22.3.0"]))
}

export async function buildRuntimeAdapters(root, experiment, output) {
  const cwd = resolve(experiment, "target/dashboard-tools")
  const modules = resolve(cwd, "node_modules")
  mkdirSync(cwd, { recursive: true })
  writeFileSync(resolve(cwd, "package.json"), JSON.stringify({ type: "module", private: true }))
  const tools = Object.entries(versions)
  if (tools.some(([name, version]) => {
    const manifest = resolve(modules, name, "package.json")
    return !existsSync(manifest) || JSON.parse(readFileSync(manifest)).version !== version
  })) {
    execFileSync("npm", ["install", "--prefix", cwd, "--no-save", "--package-lock=false", "--ignore-scripts",
      "--no-audit", "--no-fund", ...tools.map(([name, version]) => name + "@" + version)], { cwd, stdio: "inherit" })
  }
  const packages = resolve(experiment, "packages")
  execFileSync("npm", ["--prefix", "packages/dom-adapters", "run", "build"], { cwd: experiment, stdio: "inherit" })
  execFileSync("npm", ["--prefix", "packages/dom-adapters", "test"], { cwd: experiment, stdio: "inherit" })

  // Compile the real Angular components with their signal inputs and outputs before bundling.
  cpSync(resolve(packages, "angular/src"), resolve(cwd, "src"), { recursive: true })
  const config = JSON.parse(readFileSync(resolve(packages, "angular/tsconfig.json")))
  config.include = ["src/charts.ts", "src/static.ts", "src/line.ts", "src/scatterplot.ts", "src/attachment.mjs"]
  config.angularCompilerOptions.compilationMode = "full"
  config.compilerOptions.paths = {
    "@semiotic-experiment/chart-feeds/framework": [resolve(packages, "layout-feed/framework.d.mts")],
    "@semiotic-experiment/scatter-host": [resolve(packages, "browser/dist/index.d.ts")],
    "@semiotic-experiment/static-host": [resolve(packages, "static-host/dist/index.d.ts")]
  }
  writeFileSync(resolve(cwd, "tsconfig.json"), JSON.stringify(config))
  execFileSync(resolve(modules, ".bin/ngc"), ["-p", "tsconfig.json"], { cwd, stdio: "inherit" })
  const require = createRequire(resolve(cwd, "package.json"))
  const { compile } = require("svelte/compiler")
  const { transformAsync } = require("@babel/core")
  const { needsLinking } = require("@angular/compiler-cli/linker")
  const { default: linker } = require("@angular/compiler-cli/linker/babel")
  const client = resolve(root, "docs/src/v4/runtime")
  await build({
    entryPoints: ["vue", "angular", "svelte"].map(name => resolve(client, name + ".js")),
    nodePaths: [modules], outdir: output, bundle: true, format: "esm", platform: "browser",
    define: { "process.env.NODE_ENV": '"production"', ngDevMode: "false" },
    alias: {
      ...Object.fromEntries(["charts", "line", "scatterplot", "static"].flatMap(entry => [
        ["@semiotic-experiment/scatter-angular/" + entry, resolve(cwd, "dist/" + entry + ".js")],
        ["@semiotic-experiment/scatter-vue/" + entry, resolve(packages, "vue/src/" + entry + ".ts")]
      ])),
      "@semiotic-experiment/dom-adapters/svelte": resolve(packages, "dom-adapters/dist/svelte.js")
    },
    external: ["@semiotic-experiment/chart-feeds/framework", "@semiotic-experiment/scatter-host", "@semiotic-experiment/static-host"],
    plugins: [{
      // Link partial declarations in Angular itself so no compiler ships to readers.
      name: "handbook-angular",
      setup(builder) {
        builder.onLoad({ filter: /@angular\/.*\.mjs$/ }, async ({ path }) => {
          const code = readFileSync(path, "utf8")
          if (!needsLinking(path, code)) return
          const linked = await transformAsync(code, {
            filename: path, configFile: false, babelrc: false, plugins: [linker], compact: true
          })
          return { contents: linked.code, resolveDir: resolve(path, "..") }
        })
      }
    }, {
      name: "handbook-svelte",
      setup(builder) {
        builder.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
          contents: compile(readFileSync(path, "utf8"), { filename: path, generate: "client" }).js.code,
          resolveDir: cwd
        }))
      }
    }]
  })
}
