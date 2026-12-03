import { editionHref } from "./pagesPaths.js"
import { Marked, Renderer } from "marked"
import { getHeadingList, gfmHeadingId } from "marked-gfm-heading-id"
import { nativeGuides, pageByPath, sourceUrl } from "./catalog.js"

const bySource = new Map(nativeGuides.map((page) => [page.source, page.path]))
const repoOrigin = "https://repository.invalid"
// This directory is linked without a trailing slash by network-author.md.
const sourceDirectories = new Set(["experiments/semiotic-4/fixtures/network-author"])

export function referenceHref(page, href) {
  const target = new URL(href, repoOrigin + "/" + page.source)
  if (target.origin !== repoOrigin) {
    return /^(https?:|mailto:)$/.test(target.protocol) ? target.href : ""
  }
  if (href.startsWith("/") && (pageByPath.has(target.pathname) || target.pathname === "/v4-examples/chart-updates/index.html"))
    return target.pathname + target.search + target.hash
  const path = decodeURIComponent(target.pathname.slice(1))
  const route = bySource.get(path)
  let url = route ?? sourceUrl(path)
  if (!route && (path.endsWith("/") || sourceDirectories.has(path)))
    url = url.replace("/blob/", "/tree/")
  return url + target.search + target.hash
}

export function renderReference(page, markdown) {
  const headings = gfmHeadingId()
  const renderHeading = headings.renderer.heading
  let titleId
  // Retain the original Markdown anchor for links to the document's top heading.
  // React renders the catalog title there, so the article has one accessible h1.
  headings.renderer.heading = function (token) {
    const html = renderHeading.call(this, token)
    if (token.depth === 1 && !titleId) {
      titleId = getHeadingList().at(-1).id
      return ""
    }
    return html
  }
  const parser = new Marked(headings, {
    walkTokens(token) {
      if (token.type === "link") token.href = editionHref(referenceHref(page, token.href))
    },
    renderer: {
      table(token) {
        const id = getHeadingList().at(-1)?.id
        const label = id ? `aria-labelledby="${id}"` : 'aria-label="Data table"'
        return `<div class="v4-contract-table" role="region" tabindex="0" ${label}>${Renderer.prototype.table.call(this, token)}</div>`
      },
      code(token) {
        return Renderer.prototype.code.call(this, token).replace("<pre>", '<pre tabindex="0">')
      },
    },
  })
  // Only checked-in contract files pass through this parser.
  const html = parser.parse(markdown, { async: false })
  return { html, titleId }
}
