import { execFileSync } from "node:child_process"
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { join, posix } from "node:path"
import { reactToolchain } from "./build-framework-consumer.mjs"

// Copy the source and snapshots that were just built. Exclude installed
// packages, machine-specific lockfiles, native generators and assessor notes.
export async function packAuthor(output, work) {
  const root = join(output, "author")
  await mkdir(root)
  const starter = new URL("../examples/review-kit/author/", import.meta.url)
  for (const file of ["README.md", "serve.mjs"]) await cp(new URL(file, starter), join(root, file))
  await cp(join(work, "regional-orders.mjs"), join(root, "regional-orders.mjs"))
  const revision = process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  const guide = await readFile(new URL("../contracts/v3-react-profile.md", import.meta.url), "utf8")
  const source = "https://github.com/nteract/semiotic/blob/" + revision + "/experiments/semiotic-4/"
  await writeFile(join(root, "migration.md"), guide.replace(/\]\((?!https?:|#)([^)]+)\)/g,
    (_, link) => "](" + source + posix.normalize("contracts/" + link) + ")"))
  const archives = await readdir(join(output, "packages"))
  for (const kind of ["react", "plain"]) {
    const react = kind === "react"
    const from = join(work, kind + "-app")
    const app = join(root, kind)
    await mkdir(app)
    const files = react ? ["client.tsx", "server.tsx", "App.tsx", "live.d.mts"] :
      ["plain-server.mjs", "plain.mjs", "profile.mjs", "run-profile.mjs"]
    for (const file of [...files, "reports.json", "public", "live.mjs", "demo.css", "report.mjs"])
      await cp(join(from, file), join(app, file), { recursive: true })
    await cp(new URL("exercise.mjs", starter), join(app, "exercise.mjs"))
    if (react) {
      for (const file of ["build-framework-consumer.mjs", "packed-dependencies.mjs"])
        await cp(new URL(file, import.meta.url), join(app, file))
      await writeFile(join(app, "build.mjs"), 'import { compileDashboard } from "./build-framework-consumer.mjs"\nawait compileDashboard(process.cwd())\n')
    }
    const dependencies = { semiotic: "3.15.3", ...(react && reactToolchain) }
    for (const name of ["host-core", "static-host", "scatter-host", "migrate", ...(react ? ["react"] : [])]) {
      const matches = archives.filter(file => file.startsWith("semiotic-" + name + "-") && file.endsWith(".tgz"))
      if (matches.length !== 1) throw Error("Missing or ambiguous preview archive for " + name)
      dependencies["@semiotic/" + name] = "file:../packages/" + matches[0]
    }
    const scripts = { build: react ? "node build.mjs" : "node plain-server.mjs",
      preview: "node ../serve.mjs " + (react ? "dist" : "plain") }
    await writeFile(join(app, "package.json"), JSON.stringify({
      name: "regional-" + kind, private: true, type: "module", scripts, dependencies
    }, null, 2) + "\n")
  }
  await cp(join(output, "packages"), join(root, "packages"), { recursive: true })
}
