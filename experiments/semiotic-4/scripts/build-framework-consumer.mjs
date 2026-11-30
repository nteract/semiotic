import { execFileSync } from "node:child_process"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { delimiter, dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

const host = "@semiotic-experiment/scatter-host"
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
const importMap = { imports: { [host]: "./engine/index.js", [host + "/framework"]: "./engine/framework.js" } }
function indexHTML(kind) {
  const angular = kind === "angular"
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${angular ? '<base href="./">' : ''}<title>Morning bike trips · ${kind}</title>
<script type="importmap">${JSON.stringify(importMap)}</script></head>
<body>${angular ? "<trips-app></trips-app>" : '<div id="app"><!--chart-app--></div><script type="module" src="./client.' + (kind === "react" ? "tsx" : "ts") + '"></script>'}</body></html>`
}

export async function buildFrameworkConsumer(kind, experiment, work, hostTarball) {
  const adapter = join(work, kind + "-adapter")
  await mkdir(adapter, { recursive: true })
  for (const name of ["src", "package.json", "tsconfig.json"]) {
    await cp(join(experiment, "packages", kind, name), join(adapter, name), { recursive: true })
  }
  const manifestPath = join(adapter, "package.json")
  const original = await readFile(manifestPath, "utf8")
  const manifest = JSON.parse(original)
  await writeJSON(manifestPath, { ...manifest, devDependencies: { ...manifest.devDependencies, [host]: "file:" + hostTarball } })
  install(adapter)
  run(adapter, "npm", ["run", "build"])
  await writeFile(manifestPath, original)
  const packed = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", work], { cwd: adapter, encoding: "utf8" }))
  const adapterTarball = join(work, packed[0].filename)
  const app = join(work, kind + "-application")
  await cp(join(experiment, "examples/frameworks", kind), app, { recursive: true })
  await cp(join(experiment, "examples/frameworks/shared"), app, { recursive: true })
  await cp(join(experiment, "examples/live-scatter.json"), join(app, "trips.json"))
  await writeFile(join(app, "index.html"), indexHTML(kind))
  await writeJSON(join(app, "package.json"), { name: "scatter-" + kind + "-consumer", private: true, type: "module",
    dependencies: { [host]: "file:" + hostTarball, [manifest.name]: "file:" + adapterTarball,
      typescript: "6.0.3", ...versions[kind] } })
  install(app)
  if (kind === "angular") {
    bin(app, "ng", ["build", "trips"])
    return { app: join(app, "dist/browser"), adapterTarball }
  }
  const vue = kind === "vue"
  await writeFile(join(app, "vite.config.mjs"), `
    ${vue ? 'import vue from "@vitejs/plugin-vue"' : ''}
    export default {
      base: "./", plugins: ${vue ? '[vue()]' : '[]'},
      build: { rolldownOptions: { external: [${JSON.stringify(host)}, ${JSON.stringify(host + "/framework")}] } }
    }
  `)
  await writeJSON(join(app, "tsconfig.json"), { compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "bundler",
    jsx: "react-jsx", strict: true, resolveJsonModule: true, skipLibCheck: true, noEmit: true, types: ["vite/client"] } })
  bin(app, vue ? "vue-tsc" : "tsc", ["-p", "tsconfig.json"])
  bin(app, "vite", ["build"])
  bin(app, "vite", ["build", "--ssr", "server." + (vue ? "ts" : "tsx"), "--outDir", ".ssr"])
  const { render } = await import(pathToFileURL(join(app, ".ssr/server.js")).href)
  const html = join(app, "dist/index.html")
  const rendered = await render()
  await writeFile(html, (await readFile(html, "utf8")).replace("<!--chart-app-->", () => rendered))
  await cp(join(app, "node_modules", host, "dist"), join(app, "dist/engine"), { recursive: true })
  return { app: join(app, "dist"), adapterTarball }
}
