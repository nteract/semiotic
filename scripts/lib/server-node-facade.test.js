// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// The Node hosting entry re-exports the complete synchronous renderer.
function surface(name) {
  const text = readFileSync(`etc/api-surface/${name}.api.md`, "utf8")
  const start = text.indexOf("```")
  if (start === -1) throw new Error(`${name}.api.md has no surface block`)
  return text.slice(start)
}

describe("server/node facade", () => {
  it("preserves every semiotic/server export alongside the Node worker API", () => {
    const node = surface("semiotic-server-node").split("\n")
    const hostingDeclaration = /^(?:function createBoundedRenderer\(|(?:class|class-member|interface|interface-member|type) (?:BoundedRender(?:Options|ErrorCode|Error|Result)|NativeRenderResult)\b)/
    expect(node.filter(line => !hostingDeclaration.test(line)).join("\n")).toBe(surface("semiotic-server"))
    expect(surface("semiotic-server-node")).toContain("function createBoundedRenderer(")
    expect(surface("semiotic-server-edge")).not.toContain("createBoundedRenderer")
  })

  it("has a non-trivial surface to compare", () => {
    expect(surface("semiotic-server")).toMatch(/function renderChart\(/)
    expect(surface("semiotic-server")).toMatch(/function renderToImage\(/)
  })
})
