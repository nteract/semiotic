// Logical routes are also used by the standalone handbook and its v3 archive.
// The published handbook shares an origin with the stable edition at the root.
export function pagesRoute(path) {
  if (path === "/frames") return "/frame-components"
  if (path.startsWith("/v4/")) return path.slice(3)
  return path
}

export function handbookRoute(path) {
  const clean = path.replace(/\/+$/, "") || "/"
  if (clean === "/frame-components") return "/frames"
  if (["/charts/data-table", "/examples/runtime-dashboard", "/frames", "/quickstart", "/status", "/report-card", "/examples/chart-choice", "/examples/learning-hierarchy", "/examples/what-the-stacks-forgot", "/examples/the-ferry-paradox"].includes(clean) || clean.startsWith("/reference/"))
    return "/v4" + clean
  return clean
}

export function publishedHref(href) {
  if (!href.startsWith("/") || href.startsWith("//")) return href
  const [, path, suffix] = /^([^?#]*)(.*)$/.exec(href)
  if (path === "/v3" || path.startsWith("/v3/")) return (path.slice(3) || "/") + suffix
  if (path.startsWith("/v4-examples/"))
    return "/v4/examples/" + path.slice("/v4-examples/".length) + suffix
  return "/v4" + pagesRoute(path) + suffix
}

export const publishedEdition = import.meta.env?.MODE === "v4-pages"
export const editionHref = (href) => (publishedEdition ? publishedHref(href) : href)
