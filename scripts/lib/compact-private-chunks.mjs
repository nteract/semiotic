import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"

// Within a versioned package each private import only needs enough of the
// esbuild hash to identify its target. Keep public entry points unchanged.
// Reserve names case-insensitively for case-insensitive installation volumes.
export function compactPrivateChunks(directory, inputs) {
  const files = readdirSync(directory).filter(file => file.endsWith(".js"))
  const reserved = new Set(files.map(file => file.toLowerCase()))
  const names = new Map()
  for (const file of files.sort()) {
    const hash = /^c-([A-Z0-9]{8})\.min\.js$/.exec(file)?.[1]
    if (!hash) continue
    for (let length = 4; length <= hash.length; length++) {
      const name = hash.slice(0, length) + ".min.js"
      if (reserved.has(name.toLowerCase())) continue
      names.set(file, name)
      reserved.add(name.toLowerCase())
      break
    }
  }

  for (const file of files) {
    const path = join(directory, file)
    let code = readFileSync(path, "utf8")
    if (!code.includes("./c-")) continue
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
    const edits = []
    function visit(node) {
      const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined
      if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith("./")) {
        const target = names.get(specifier.text.slice(2))
        if (target) edits.push([specifier.getStart(source), specifier.end, target])
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    for (const [start, end, target] of edits.reverse())
      code = code.slice(0, start) + JSON.stringify("./" + target) + code.slice(end)
    if (edits.length) writeFileSync(path, code)
  }

  for (const [file, name] of names) {
    renameSync(join(directory, file), join(directory, name))
    if (inputs[file]) {
      inputs[name] = inputs[file]
      delete inputs[file]
    }
  }
}
