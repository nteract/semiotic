import { flattenNav } from "../components/navData.js"
import { EXAMPLE_DEFINITIONS } from "../pages/examples/exampleDefinitions.js"

const articlePaths = new Set([
  "/",
  "/blog",
  ...flattenNav().map(({ path }) => path),
  ...EXAMPLE_DEFINITIONS.map(({ path }) => path),
])

function preserveEdition(anchor) {
  const href = anchor.getAttribute("href")
  if (!href?.startsWith("/") || href.startsWith("//") || href.startsWith("/v3/")) return
  const { pathname } = new URL(href, window.location.origin)
  const path = pathname.replace(/\/$/, "") || "/"
  const isArticle = articlePaths.has(path) || /^\/blog\/[^/.]+$/.test(path)
  if (isArticle || path === "/llms.txt" || path === "/llms-full.txt") {
    anchor.setAttribute("href", "/v3" + href)
  }
}

// React Router prefixes its own links. Archived prose also contains plain HTML
// anchors. Rebase those article URLs while assets continue to use the site root.
export function preserveArchiveLinks(root) {
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes") {
        if (record.target instanceof HTMLAnchorElement) preserveEdition(record.target)
        continue
      }
      for (const node of record.addedNodes) {
        if (node instanceof HTMLAnchorElement) preserveEdition(node)
        else if (node instanceof HTMLElement) {
          node.querySelectorAll('a[href^="/"]').forEach(preserveEdition)
        }
      }
    }
  })
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["href"] })
}
