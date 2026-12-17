import { hierarchyLayoutPlugin } from "./hierarchyLayoutPlugin"
import type { RealtimeNode, RealtimeEdge, NetworkPipelineConfig } from "../networkTypes"
import type { Datum } from "../../charts/shared/datumTypes"

type CirclePackPositionedNode = RealtimeNode & { __radius?: number }

describe("hierarchyLayoutPlugin", () => {
  const sampleHierarchy = {
    name: "root",
    children: [
      {
        name: "A",
        value: 10,
        children: [
          { name: "A1", value: 5 },
          { name: "A2", value: 5 }
        ]
      },
      {
        name: "B",
        value: 8,
        children: [
          { name: "B1", value: 3 },
          { name: "B2", value: 5 }
        ]
      }
    ]
  }

  it("reports supportsStreaming false and hierarchical true", () => {
    expect(hierarchyLayoutPlugin.supportsStreaming).toBe(false)
    expect(hierarchyLayoutPlugin.hierarchical).toBe(true)
  })

  it("handles missing __hierarchyRoot gracefully", () => {
    const nodes: RealtimeNode[] = []
    const edges: RealtimeEdge[] = []
    const config: NetworkPipelineConfig = { chartType: "tree" }
    hierarchyLayoutPlugin.computeLayout(nodes, edges, config, [600, 600])
    // Should not throw, nodes should still be empty
    expect(nodes.length).toBe(0)
  })

  describe("tree layout", () => {
    it.each(["horizontal", "vertical", "radial"] as const)(
      "keeps %s boundary labels inside a compact plot",
      (treeOrientation) => {
        const nodes: RealtimeNode[] = []
        const edges: RealtimeEdge[] = []
        const config: NetworkPipelineConfig = {
          chartType: "tree", treeOrientation,
          __hierarchyRoot: { name: "Root", children: Array.from({ length: 18 }, (_, i) => ({ name: `Leaf number ${i}` })) },
          showLabels: true, nodeIDAccessor: "name"
        }
        const size: [number, number] = [360, 360]
        hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
        const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)
        expect(scene.labels).toHaveLength(nodes.length)
        for (const label of scene.labels) {
          const width = label.text.length * label.fontSize! * 0.6
          const left = label.x - (label.anchor === "end" ? width : label.anchor === "middle" ? width / 2 : 0)
          expect(left).toBeGreaterThanOrEqual(0)
          expect(left + width).toBeLessThanOrEqual(size[0])
          expect(label.y - 6).toBeGreaterThanOrEqual(0)
          expect(label.y + 6).toBeLessThanOrEqual(size[1])
        }
      }
    )

    it("populates nodes and edges from hierarchy", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "tree",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        showLabels: true
      }
      const size: [number, number] = [600, 600]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)

      // 5 nodes: root, A, B, A1, A2, B1, B2 = 7 total
      expect(nodes.length).toBe(7)
      // Edges = parent-child links (6 links for 7 nodes in a tree)
      expect(edges.length).toBe(6)
    })

    it("sets correct depth on nodes", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "tree",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy
      }

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, [600, 600])

      const root = nodes.find(n => n.id === "root")
      const nodeA = nodes.find(n => n.id === "A")
      const nodeA1 = nodes.find(n => n.id === "A1")

      expect(root!.depth).toBe(0)
      expect(nodeA!.depth).toBe(1)
      expect(nodeA1!.depth).toBe(2)
    })

    it("buildScene returns circle nodes and curved edges for tree", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "tree",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        showLabels: true
      }
      const size: [number, number] = [600, 600]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
      const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)

      expect(scene.sceneNodes.length).toBeGreaterThan(0)
      for (const sn of scene.sceneNodes) {
        expect(sn.type).toBe("circle")
      }

      expect(scene.sceneEdges.length).toBeGreaterThan(0)
      for (const se of scene.sceneEdges) {
        expect(se.type).toBe("curved")
      }

      expect(scene.labels.length).toBeGreaterThan(0)
    })
  })

  describe("treemap layout", () => {
    it("populates nodes with rect positions", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "treemap",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy
      }
      const size: [number, number] = [600, 400]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)

      expect(nodes.length).toBeGreaterThan(0)
      // Treemap has no edges
      expect(edges.length).toBe(0)

      // Leaf nodes should have positive dimensions
      const leaves = nodes.filter(n => !n.data?.children || n.data.children.length === 0)
      for (const leaf of leaves) {
        expect(leaf.width).toBeGreaterThan(0)
        expect(leaf.height).toBeGreaterThan(0)
      }
    })

    it("buildScene returns rect nodes for treemap", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "treemap",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        showLabels: true
      }
      const size: [number, number] = [600, 400]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
      const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)

      expect(scene.sceneNodes.length).toBeGreaterThan(0)
      for (const sn of scene.sceneNodes) {
        expect(sn.type).toBe("rect")
      }

      // Treemap has no edges in the scene
      expect(scene.sceneEdges.length).toBe(0)
    })

    it("preserves per-fill and per-stroke opacity in treemap scene nodes", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "treemap",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        nodeStyle: () => ({
          fill: "#64748b",
          fillOpacity: 0.45,
          stroke: "#ffffff",
          strokeOpacity: 0.7,
        }),
      }
      const size: [number, number] = [600, 400]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
      const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)
      const rect = scene.sceneNodes.find(node => node.type === "rect")

      expect(rect?.style.fillOpacity).toBe(0.45)
      expect(rect?.style.strokeOpacity).toBe(0.7)
    })

    it("calls a nodeLabel function with the original datum (not the scene node wrapper)", () => {
      // The user datum carries a `label` field that lives only on the
      // original object — the scene node nests it under `.data`. A
      // nodeLabel *function* must receive that datum so accessors read
      // the same fields as colorBy/nodeStyle/tooltip.
      const labelledHierarchy = {
        name: "root",
        label: "Everything",
        children: [
          {
            name: "A",
            label: "Branch A",
            children: [
              { name: "A1", label: "Leaf A1", value: 6 },
              { name: "A2", label: "Leaf A2", value: 6 }
            ]
          }
        ]
      }
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "treemap",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: labelledHierarchy,
        showLabels: true,
        // Parent labels render in the paddingTop band, leaves centered.
        labelMode: "all",
        paddingTop: 18,
        nodeLabel: (d: Datum) => String(d.label)
      }
      const size: [number, number] = [600, 400]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
      const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)

      const texts = scene.labels.map(l => l.text)
      // Parent ("Branch A") and leaves resolve from the datum, not the
      // node id ("A"/"A1") — proving the function received `d.data`.
      expect(texts).toContain("Branch A")
      expect(texts).toContain("Leaf A1")
      expect(texts).toContain("Leaf A2")
      expect(texts).not.toContain("A")
    })
  })

  describe("treemap icons and label strips", () => {
    const ICON = { paths: ["M0 0h24v24H0z"], color: "#123456" }
    const build = (extra: Partial<NetworkPipelineConfig>, size: [number, number] = [600, 400]) => {
      const nodes: RealtimeNode[] = []
      const config: NetworkPipelineConfig = {
        chartType: "treemap",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        showLabels: true,
        ...extra
      }
      hierarchyLayoutPlugin.computeLayout(nodes, [], config, size)
      return { nodes, scene: hierarchyLayoutPlugin.buildScene(nodes, [], config, size) }
    }

    it("puts an icon on each leaf with its label beneath it", () => {
      const { nodes, scene } = build({ nodeIcon: () => ICON })
      const leaves = scene.sceneNodes.filter((n) => n.type === "rect" && n.icon)
      expect(leaves.map((n) => n.id).sort()).toEqual(["A1", "A2", "B1", "B2"])
      for (const leaf of leaves) {
        if (leaf.type !== "rect" || !leaf.icon) continue
        const node = nodes.find((n) => n.id === leaf.id)!
        expect(leaf.icon.color).toBe("#123456")
        expect(leaf.icon.size).toBeLessThanOrEqual(28)
        expect(leaf.icon.cx).toBeCloseTo((node.x0 + node.x1) / 2, 6)
        const label = scene.labels.find((l) => l.text === leaf.id)!
        expect(label.y, "the label sits under its icon").toBeGreaterThan(leaf.icon.cy + leaf.icon.size / 2)
      }
    })

    it("drops a leaf's label where it and the icon don't both fit, and an icon under 8px", () => {
      const roomy = build({ nodeIcon: () => ICON }, [600, 400])
      expect(roomy.scene.labels.some((l) => l.text === "A1")).toBe(true)
      const short = build({ nodeIcon: () => ICON }, [600, 40])
      expect(short.scene.sceneNodes.some((n) => n.type === "rect" && n.icon), "icons still fit").toBe(true)
      expect(short.scene.labels.some((l) => l.text === "A1"), "but no labels beside them").toBe(false)
      const tiny = build({ nodeIcon: () => ICON }, [60, 30])
      expect(tiny.scene.sceneNodes.some((n) => n.type === "rect" && n.icon)).toBe(false)
    })

    it("reserves a strip only on the containers a strip function names", () => {
      const strip = (_: Datum, depth: number) => (depth === 1 ? 20 : 0)
      const { nodes, scene } = build({ labelMode: "all", padding: 0, paddingBottom: strip })
      const root = nodes.find((n) => n.id === "root")!
      const branch = nodes.find((n) => n.id === "A")!
      expect(Math.max(...nodes.filter((n) => n.depth === 1).map((n) => n.y1)), "no strip under the root").toBeCloseTo(root.y1, 6)
      expect(Math.max(...nodes.filter((n) => n.id === "A1" || n.id === "A2").map((n) => n.y1))).toBeCloseTo(branch.y1 - 20, 6)
      expect(scene.labels.some(l => l.text === "root")).toBe(false)
      expect(scene.labels.find((l) => l.text === "A")!.y).toBeCloseTo(branch.y1 - 20 + 12, 6)
    })

    it("honors a zero strip on flat containers and ignores unusable icon geometry", () => {
      const { scene } = build({
        nodeIcon: () => ({ ...ICON, viewBox: 0 }),
        labelMode: "parent",
        paddingTop: (_, depth) => depth === 1 ? 18 : 0
      })
      expect(scene.labels.map(l => l.text).sort()).toEqual(["A", "B"])
      expect(scene.sceneNodes.some(n => n.type === "rect" && n.icon)).toBe(false)
    })

    it("labels branches in a bottom strip when paddingBottom is set", () => {
      const { nodes, scene } = build({ labelMode: "all", paddingBottom: 20 })
      const branch = nodes.find((n) => n.id === "A")!
      const label = scene.labels.find((l) => l.text === "A")!
      expect(label.y).toBeCloseTo(branch.y1 - 20 + 12, 6)
      for (const leaf of nodes.filter((n) => n.id === "A1" || n.id === "A2")) {
        expect(leaf.y1, "children stop above the strip").toBeLessThanOrEqual(branch.y1 - 20 + 1e-6)
      }
    })
  })

  describe("circlepack layout", () => {
    it("populates nodes with circle positions", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "circlepack",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy
      }
      const size: [number, number] = [600, 600]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)

      expect(nodes.length).toBeGreaterThan(0)
      expect(edges.length).toBe(0)

      // Nodes should have radius stored
      for (const node of nodes) {
        expect((node as CirclePackPositionedNode).__radius).toBeDefined()
      }
    })

    it("buildScene returns circle nodes for circlepack", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "circlepack",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        showLabels: true
      }
      const size: [number, number] = [600, 600]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
      const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)

      expect(scene.sceneNodes.length).toBeGreaterThan(0)
      for (const sn of scene.sceneNodes) {
        expect(sn.type).toBe("circle")
      }

      expect(scene.sceneEdges.length).toBe(0)
    })
  })

  describe("colorByDepth", () => {
    it("applies depth-based colors in treemap buildScene", () => {
      const nodes: RealtimeNode[] = []
      const edges: RealtimeEdge[] = []
      const config: NetworkPipelineConfig = {
        chartType: "treemap",
        childrenAccessor: "children",
        nodeIDAccessor: "name",
        __hierarchyRoot: sampleHierarchy,
        colorByDepth: true,
        showLabels: false
      }
      const size: [number, number] = [600, 400]

      hierarchyLayoutPlugin.computeLayout(nodes, edges, config, size)
      const scene = hierarchyLayoutPlugin.buildScene(nodes, edges, config, size)

      // Different depth nodes should have different fill colors
      const fills = new Set(scene.sceneNodes.map((sn) => sn.style.fill))
      expect(fills.size).toBeGreaterThan(1)
    })
  })
})
