import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { nativeGuides } from "./catalog.js"
import { referenceHref, renderReference } from "./referenceMarkdown.js"

const page = nativeGuides.find(({ path }) => path === "/v4/reference/network-author")

describe("handbook contract reader", () => {
  it("preserves routes, source files, directory targets and fragments", () => {
    expect(referenceHref(page, "axis-labels.md#author-settings")).toBe(
      "/v4/reference/axis-labels#author-settings",
    )
    expect(referenceHref(page, "#choose-a-reading-goal")).toBe(
      "/v4/reference/network-author#choose-a-reading-goal",
    )
    expect(referenceHref(page, "/v4/frames?frame=flows")).toBe("/v4/frames?frame=flows")
    expect(referenceHref(page, "../fixtures/network-author")).toContain(
      "/tree/experiment/semiotic-4-rust-lean/",
    )
    expect(referenceHref(page, "../crates/network/src/author.rs#L17")).toMatch(
      /\/blob\/.+\/crates\/network\/src\/author\.rs#L17$/,
    )
    expect(referenceHref(page, "https://example.org/axis#ticks")).toBe(
      "https://example.org/axis#ticks",
    )
  })

  it.each(nativeGuides)("renders accessible sections, tables and code in $title", (guide) => {
    const file = fileURLToPath(new URL("../../../" + guide.source, import.meta.url))
    const { html, titleId } = renderReference(guide, readFileSync(file, "utf8"))
    const container = document.createElement("article")
    const title = document.createElement("h1")
    title.id = titleId
    title.textContent = guide.title
    container.append(title)
    container.insertAdjacentHTML("beforeend", html)
    expect(titleId).toBeTruthy()
    expect(container.querySelectorAll("h1")).toHaveLength(1)
    const ids = Array.from(container.querySelectorAll("[id]"), (element) => element.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const table of container.querySelectorAll("table")) {
      expect(table.parentElement.tabIndex).toBe(0)
      expect(ids).toContain(table.parentElement.getAttribute("aria-labelledby"))
    }
    for (const code of container.querySelectorAll("pre")) expect(code.tabIndex).toBe(0)
  })
})
