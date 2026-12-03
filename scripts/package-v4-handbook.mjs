import assert from "node:assert/strict"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { blogEntriesMeta } from "../docs/src/blog/entries-meta.js"
import {
  chartRedirects,
  pages,
  playgroundRedirects,
  sections,
  statusLabels
} from "../docs/src/v4/catalog.js"
import {
  handbookRoute,
  pagesRoute,
  publishedHref
} from "../docs/src/v4/pagesPaths.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const target = resolve(root, "experiments/semiotic-4/target")
const directory = join(target, "pages/v4")
const shell = readFileSync(join(directory, "index.html"), "utf8")
const escapeHtml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
const posts = blogEntriesMeta.map(({ slug, title, excerpt }) => ({
  path: "/blog/" + slug,
  title,
  description: excerpt
}))
const articles = [
  { path: "/", title: "Semiotic 4 handbook" },
  ...sections,
  ...pages,
  ...posts
]
const entries = new Map(articles.map((page) => [page.path, page]))
for (const [path, redirect] of Object.entries({
  ...chartRedirects,
  ...playgroundRedirects
})) {
  const destination = entries.get(redirect.split("#")[0])
  assert.ok(destination, `Unknown handbook redirect ${redirect}`)
  entries.set(path, { path, title: destination.title })
}
const paths = new Set()
for (const page of entries.values()) {
  const route = pagesRoute(page.path)
  assert.equal(
    handbookRoute(route),
    page.path,
    `Ambiguous handbook route ${page.path}`
  )
  assert.ok(!paths.has(route), `Duplicate published route ${route}`)
  paths.add(route)
  const title = escapeHtml(page.title)
  const summaries = [
    page.description,
    page.support && statusLabels[page.support.status],
    page.support?.available,
    page.support?.remaining
  ]
  const fallback = `<noscript><main><h1>${title}</h1>${summaries
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join(
      ""
    )}<a href="/v4/llms-full.txt">Read the complete handbook in plain text</a></main></noscript>`
  const routeDir = join(directory, route)
  mkdirSync(routeDir, { recursive: true })
  writeFileSync(
    join(routeDir, "index.html"),
    shell
      .replace(
        "<title>Semiotic documentation</title>",
        `<title>${title} | Semiotic 4</title>`
      )
      .replace('<div id="root"></div>', '<div id="root"></div>' + fallback)
  )
}

// The machine-readable references include local package commands and code samples.
// Rewrite Markdown link destinations in prose, preserving fenced source verbatim.
for (const name of ["llms.txt", "llms-full.txt"]) {
  const input = readFileSync(join(target, "docs-assets", name), "utf8")
  let fence
  const output = input
    .split("\n")
    .map((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
      if (fence) {
        if (marker?.startsWith(fence) && line.trim() === marker)
          fence = undefined
        return line
      }
      if (marker) {
        fence = marker
        return line
      }
      return line.replace(
        /\]\((\/(?!\/)[^()\s]*)\)/g,
        (_, href) => `](${publishedHref(href)})`
      )
    })
    .join("\n")
  writeFileSync(join(directory, name), output)
}
console.log(
  `Prepared ${paths.size} direct handbook routes and both edition-specific machine indexes in ${directory}`
)
