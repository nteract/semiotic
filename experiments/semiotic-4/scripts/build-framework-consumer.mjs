import { execFileSync } from "node:child_process"
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { delimiter, dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { dependencySpecs } from "./packed-dependencies.mjs"

const host = "@semiotic-experiment/scatter-host"
const shared = "@semiotic-experiment/host-core"
const staticHost = "@semiotic-experiment/static-host"
const feeds = "@semiotic-experiment/chart-feeds"
const versions = {
  react: { react: "19.3.1", "react-dom": "19.3.1", "@types/react": "19.3.3", "@types/react-dom": "19.3.0", vite: "8.3.3" },
  vue: { vue: "3.5.46", "@vitejs/plugin-vue": "6.0.11", "vue-tsc": "3.3.14", vite: "8.3.3" },
  angular: { "@angular/core": "22.3.0", "@angular/common": "22.3.0", "@angular/compiler": "22.3.0",
    "@angular/compiler-cli": "22.3.0", "@angular/platform-browser": "22.3.0", "@angular/platform-server": "22.3.0",
    "@angular/router": "22.3.0", "@angular/ssr": "22.3.0", "@angular/build": "22.3.0", "@angular/cli": "22.3.0",
    rxjs: "7.8.2" }
}

async function writeJSON(file, value) { await writeFile(file, JSON.stringify(value, null, 2) + "\n") }
function run(cwd, command, args) {
  // npm, Vite and the Angular CLI use env-based shebangs. Keep every build on
  // the same Node version as the process that opened the external consumer.
  const path = [dirname(process.execPath), process.env.PATH].filter(Boolean).join(delimiter)
  execFileSync(command, args, { cwd, stdio: "inherit", env: { ...process.env, PATH: path, NG_CLI_ANALYTICS: "false" } })
}
const install = cwd => run(cwd, "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false"])
const bin = (cwd, name, args) => run(cwd, join(cwd, "node_modules/.bin", name), args)

// Preserve relative worker and WASM URLs by serving the host's published ESM tree.
const scatterImports = { [host]: "./engine/index.js", [host + "/framework"]: "./engine/framework.js" }
// Those trees import the package the hosts share by name. The page maps that name to the folder it is served from.
const pageImports = (imports, name = shared) => ({ ...imports, [name + "/"]: "./shared-engine/" })
function indexHTML(kind, imports, title) {
  const angular = kind === "angular"
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${angular ? '<base href="./">' : ''}<title>${title} · ${kind}</title>
<script type="importmap">${JSON.stringify({ imports })}</script></head>
<body>${angular ? "<trips-app></trips-app>" : '<div id="app"><!--chart-app--></div><script type="module" src="./client.' + (kind === "react" ? "tsx" : "ts") + '"></script>'}</body></html>`
}

export function packPackage(directory, destination) {
  const packed = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", destination],
    { cwd: directory, encoding: "utf8" }))
  return join(destination, packed[0].filename)
}

// The scatter-only adapter build needs the secondary entry's types. Stage a
// declaration-only compiler dependency without building or installing static WASM.
// The static host compiles against the package the hosts share. The staged copy installs the tarball
// that the packed scatterplot host depends on, so both hosts' declarations name the same files.
export async function packStaticDeclarations(experiment, work, hostTarball) {
  const staged = join(work, "static-declarations")
  await mkdir(staged)
  for (const name of ["src", "package.json", "tsconfig.json"]) {
    await cp(join(experiment, "packages/static-host", name), join(staged, name), { recursive: true })
  }
  const manifest = join(staged, "package.json")
  const original = await readFile(manifest, "utf8")
  await writeJSON(manifest, { ...JSON.parse(original), dependencies: dependencySpecs(hostTarball), devDependencies: { typescript: "6.0.3" } })
  install(staged)
  bin(staged, "tsc", ["-p", "tsconfig.json", "--emitDeclarationOnly"])
  await writeFile(manifest, original)
  return packPackage(staged, work)
}

export async function buildFrameworkConsumer(kind, experiment, work, hostTarball, options) {
  const staticTarball = options.staticTarball ?? options.declarationsTarball
  const imports = {
    ...scatterImports,
    ...(options.staticTarball && { [staticHost]: "./static-engine/index.js" }),
    ...(options.feedsTarball && { [feeds + "/framework"]: "./feed-engine/framework.mjs" })
  }

  const adapter = join(work, kind + "-adapter")
  await mkdir(adapter, { recursive: true })
  for (const name of ["src", "package.json", "tsconfig.json"]) {
    await cp(join(experiment, "packages", kind, name), join(adapter, name), { recursive: true })
  }
  const manifestPath = join(adapter, "package.json")
  const original = await readFile(manifestPath, "utf8")
  const manifest = JSON.parse(original)
  // Each host depends on the package they share. Its tarball sits beside the host's and is installed with it.
  const sharedTarball = dependencySpecs(hostTarball)
  await writeJSON(manifestPath, { ...manifest, devDependencies: { ...manifest.devDependencies, ...sharedTarball,
    [host]: "file:" + hostTarball, [staticHost]: "file:" + staticTarball } })
  install(adapter)
  // Compile the optional chart entry even for a scatter-only application. Its
  // declarations use the animation and semantic types of the shared package installed above.
  const feedTypes = join(adapter, "node_modules", feeds)
  await mkdir(feedTypes, { recursive: true })
  const feedPackage = join(experiment, "packages/layout-feed")
  for (const name of await readdir(feedPackage)) {
    if (name === "package.json" || name.endsWith(".d.mts"))
      await cp(join(feedPackage, name), join(feedTypes, name))
  }
  run(adapter, "npm", ["run", "build"])
  await writeFile(manifestPath, original)
  const adapterTarball = packPackage(adapter, work)
  const app = join(work, kind + "-application")
  await cp(join(experiment, "examples/frameworks", kind), app, { recursive: true })
  await cp(join(experiment, "examples/frameworks/shared"), app, { recursive: true })
  if (options.prepare) await options.prepare(app, kind)
  await writeFile(join(app, "index.html"), indexHTML(kind, pageImports(imports), options.title ?? "Morning bike trips"))
  await writeJSON(join(app, "package.json"), { name: "scatter-" + kind + "-consumer", private: true, type: "module",
    dependencies: { ...sharedTarball, [host]: "file:" + hostTarball, [manifest.name]: "file:" + adapterTarball,
      ...(options.staticTarball && { [staticHost]: "file:" + staticTarball }),
      ...(options.migrationTarball && { "@semiotic/migrate": "file:" + options.migrationTarball }),
      ...(options.feedsTarball && { [feeds]: "file:" + options.feedsTarball }), typescript: "6.0.3", ...versions[kind] } })
  if (options.upgrade) await options.upgrade(app)
  else install(app)
  if (options.checkInstalled) await options.checkInstalled(app, kind)
  const assets = { [host]: "engine", [shared]: "shared-engine", ...(options.staticTarball && { [staticHost]: "static-engine" }) }
  // A second consumer can reuse the installed dependencies and packed adapter.
  let revision = 0
  async function build(prepare) {
    if (prepare) await prepare(app, kind)
    const output = await compileApplication(kind, app, imports, assets, revision++)
    if (options.feedsTarball) await cp(join(app, "node_modules", feeds), join(output, "feed-engine"), { recursive: true })
    return output
  }
  return { app: await build(), adapterTarball, rebuild: build }
}

// A staged upgrade owns its package.json and lockfile across each build.
export const reactToolchain = { ...versions.react, typescript: "6.0.3" }

export async function compileDashboard(app) {
  const imports = { "@semiotic/static-host": "./static-engine/index.js",
    "@semiotic/scatter-host/framework": "./scatter-engine/framework.js" }
  await writeFile(join(app, "index.html"), indexHTML("react", pageImports(imports, "@semiotic/host-core"), "Regional orders"))
  return compileApplication("react", app, imports, {
    "@semiotic/static-host": "static-engine", "@semiotic/scatter-host": "scatter-engine", "@semiotic/host-core": "shared-engine"
  })
}

export async function buildDeliveryApplication(kind, experiment, app, dependencies, prepare) {
  await cp(join(experiment, "examples/frameworks", kind), app, { recursive: true })
  await cp(join(experiment, "examples/frameworks/shared/demo.css"), join(app, "demo.css"))
  await prepare(app)
  await writeFile(join(app, "index.html"), indexHTML(kind, {}, "Compiled chart delivery"))
  await writeJSON(join(app, "package.json"), { name: "delivery-" + kind, private: true, type: "module",
    dependencies: { ...dependencies, typescript: "6.0.3", ...versions[kind] } })
  install(app)
  return compileApplication(kind, app, {}, {})
}

async function compileApplication(kind, app, imports, assets, revision = 0) {
  if (kind === "angular") {
    const configFile = join(app, "angular.json")
    const config = JSON.parse(await readFile(configFile, "utf8"))
    const build = config.projects.trips.architect.build.options
    build.externalDependencies = Object.keys(imports)
    build.assets = Object.entries(assets).map(([pkg, output]) => ({
      glob: "**/*", input: "node_modules/" + pkg + "/dist", output
    }))
    await writeJSON(configFile, config)
    bin(app, "ng", ["build", "trips"])
    return join(app, "dist/browser")
  }
  const vue = kind === "vue"
  await writeFile(join(app, "vite.config.mjs"), `
    ${vue ? 'import vue from "@vitejs/plugin-vue"' : ''}
    export default {
      base: "./", plugins: ${vue ? '[vue()]' : '[]'},
      build: { rolldownOptions: { external: ${JSON.stringify(Object.keys(imports))} } }
    }
  `)
  await writeJSON(join(app, "tsconfig.json"), { compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "bundler",
    jsx: "react-jsx", strict: true, resolveJsonModule: true, skipLibCheck: true, noEmit: true, types: ["vite/client"] } })
  bin(app, vue ? "vue-tsc" : "tsc", ["-p", "tsconfig.json"])
  bin(app, "vite", ["build"])
  bin(app, "vite", ["build", "--ssr", "server." + (vue ? "ts" : "tsx"), "--outDir", ".ssr"])
  // Node caches modules by URL. Each build must hydrate its own server markup.
  const server = pathToFileURL(join(app, ".ssr/server.js"))
  server.searchParams.set("revision", revision)
  const { render } = await import(server.href)
  const html = join(app, "dist/index.html")
  const rendered = await render()
  await writeFile(html, (await readFile(html, "utf8")).replace("<!--chart-app-->", () => rendered))
  for (const [pkg, path] of Object.entries(assets)) {
    await cp(join(app, "node_modules", pkg, "dist"), join(app, "dist", path), { recursive: true })
  }
  return join(app, "dist")
}
