import React from "react"
import { Treemap } from "semiotic/network"

import ComponentMeta from "../../components/ComponentMeta"
import PropTable from "../../components/PropTable"
import LiveExample from "../../components/LiveExample"
import CodeBlock from "../../components/CodeBlock"
import PageLayout from "../../components/PageLayout"
import ChartGrounding from "../../components/ChartGrounding"
import { Link } from "react-router-dom"

// Sample data

const sampleData = {
  name: "Budget",
  children: [
    {
      name: "Engineering",
      children: [
        { name: "Frontend", value: 180 },
        { name: "Backend", value: 220 },
        { name: "DevOps", value: 80 },
      ],
    },
    {
      name: "Marketing",
      children: [
        { name: "Digital", value: 150 },
        { name: "Content", value: 90 },
        { name: "Events", value: 60 },
      ],
    },
    {
      name: "Sales",
      children: [
        { name: "Direct", value: 200 },
        { name: "Channel", value: 130 },
      ],
    },
    { name: "HR", value: 120 },
  ],
}

// Props definition for PropTable

const treemapProps = [
  { name: "data", type: "object", required: true, default: null, description: "Hierarchical data structure with children and values." },
  { name: "childrenAccessor", type: "string | function", required: false, default: '"children"', description: "Field name or function to access children array." },
  { name: "valueAccessor", type: "string | function", required: false, default: '"value"', description: "Field name or function to access node value for sizing." },
  { name: "nodeIdAccessor", type: "string | function", required: false, default: '"name"', description: "Field name or function to access node identifier." },
  { name: "colorBy", type: "string | function", required: false, default: null, description: "Field name or function to determine node color." },
  { name: "colorScheme", type: "string | array", required: false, default: '"category10"', description: "Color scheme for nodes or custom colors array." },
  { name: "colorByDepth", type: "boolean", required: false, default: "false", description: "Color nodes by hierarchy depth level." },
  { name: "legend", type: "LegendValue", required: false, default: null, description: "Additional legend groups follow the inferred colorBy legend. A frameProps.legend override replaces both." },
  { name: "showLegend", type: "boolean", required: false, default: "true (when colorBy set)", description: "Show a categorical legend for colorBy." },
  { name: "legendPosition", type: '"right" | "left" | "top" | "bottom"', required: false, default: '"right"', description: "Position the legend around the plot." },
  { name: "legendInteraction", type: '"highlight" | "isolate" | "none"', required: false, default: '"none"', description: "Highlight or isolate categories from the legend." },
  { name: "showLabels", type: "boolean", required: false, default: "true", description: "Show labels on treemap cells." },
  { name: "labelMode", type: '"leaf" | "parent" | "all"', required: false, default: '"leaf"', description: 'Which nodes to label. "leaf" labels only leaf nodes, "parent" labels group headers, "all" labels everything.' },
  { name: "nodeIcon", type: "function", required: false, default: null, description: "Receives a leaf datum. Return an object with SVG paths and optional viewBox size, color and fillRule, or null to omit the icon. Icons use 8–28 layout pixels." },
  { name: "nodeLabel", type: "string | function", required: false, default: "nodeIdAccessor", description: "Node label accessor." },
  { name: "padding", type: "number", required: false, default: "4", description: "Padding between parent and child rectangles (pixels). Makes parent containers visible." },
  { name: "paddingTop", type: "number | function", required: false, default: '18 for parent and all labels', description: "Reserve space for parent labels. A function of (datum, depth) can return 0 to skip a level. Perspective moves the strip to the nearer edge." },
  { name: "enableHover", type: "boolean", required: false, default: "true", description: "Enable hover annotations." },
  { name: "tooltip", type: "object | function", required: false, default: null, description: "Tooltip configuration or render function." },
  { name: "width", type: "number", required: false, default: "600", description: "Chart width in pixels." },
  { name: "height", type: "number", required: false, default: "600", description: "Chart height in pixels." },
  { name: "margin", type: "object", required: false, default: "{ top: 10, bottom: 10, left: 10, right: 10 }", description: "Primary/mobile layout padding without Cartesian axis gutters. Titles and legends reserve additional space; context and sparkline use compact insets." },
  { name: "title", type: "string", required: false, default: null, description: "Chart title displayed at the top." },
  { name: "perspective", type: "string | object", required: false, default: '"flat"', description: <>{'Parallel projection applied after layout: "isometric", "pixel", "dimetric", "military", "cabinet", or a config object (elevation, ground grid/plate, regions, edges.route, labels, transition). Cells lie on the ground; marks: "extrude" raises leaf cells into prisms while containers stay flat. The parent label strip follows the viewer-facing edge. Tooltips and keyboard focus follow the projected marks. Use for categorical or topological positions, not measured ones.'} <Link to="/features/perspective">See Perspective</Link>.</> },
  { name: "frameProps", type: "object", required: false, default: null, description: "Additional StreamNetworkFrame props for advanced customization." },
]

// Component

export default function TreemapPage() {
  return (
    <PageLayout
      title="Treemap"
      tier="charts"
      breadcrumbs={[
        { label: "Charts", path: "/charts" },
        { label: "Network", path: "/charts" },
        { label: "Treemap", path: "/charts/treemap" },
      ]}
      prevPage={{ title: "Tree Diagram", path: "/charts/tree-diagram" }}
      nextPage={{ title: "Circle Pack", path: "/charts/circle-pack" }}
    >
      <ComponentMeta
        componentName="Treemap"
        importStatement='import { Treemap } from "semiotic/network"'
        tier="charts"
        wraps="StreamNetworkFrame"
        wrapsPath="/frames/network-frame"
        related={[
          { name: "CirclePack", path: "/charts/circle-pack" },
          { name: "TreeDiagram", path: "/charts/tree-diagram" },
          { name: "StreamNetworkFrame", path: "/frames/network-frame" },
        ]}
      />

      <p>
        Treemap visualizes hierarchical data as nested rectangles. Each
        rectangle's area is proportional to its value, making it easy to spot
        the largest and smallest items in a hierarchy. It wraps{" "}
        <Link to="/frames/network-frame">StreamNetworkFrame</Link> with{" "}
        <code>networkType="treemap"</code>.
      </p>

      {/* Quick Start */}
      <ChartGrounding component="Treemap" />

      <h2 id="quick-start">Quick Start</h2>

      <p>
        Pass hierarchical data with <code>children</code> arrays and{" "}
        <code>value</code> fields on leaf nodes. The treemap layout sizes
        each cell proportionally.
      </p>

      <LiveExample
        frameProps={{
          data: sampleData,
          nodeIdAccessor: "name",
          valueAccessor: "value",
          colorBy: "name",
        }}
        type={Treemap}
        startHidden={false}
        overrideProps={{
          data: `{
  name: "Budget",
  children: [
    { name: "Engineering", children: [
      { name: "Frontend", value: 180 },
      { name: "Backend", value: 220 },
      { name: "DevOps", value: 80 }
    ]},
    { name: "Marketing", children: [
      { name: "Digital", value: 150 },
      { name: "Content", value: 90 },
      { name: "Events", value: 60 }
    ]},
    { name: "Sales", children: [
      { name: "Direct", value: 200 },
      { name: "Channel", value: 130 }
    ]},
    { name: "HR", value: 120 }
  ]
}`,
          colorBy: '"name"',
        }}
        hiddenProps={{}}
      />

      <h2 id="examples">Examples</h2>

      <h3 id="color-by-depth">Color by Depth</h3>
      <p>
        Use <code>colorByDepth</code> to automatically color nodes based on
        their level in the hierarchy.
      </p>

      <LiveExample
        frameProps={{
          data: sampleData,
          nodeIdAccessor: "name",
          valueAccessor: "value",
          colorByDepth: true,
        }}
        type={Treemap}
        overrideProps={{
          data: "hierarchyData",
          colorByDepth: "true",
        }}
        hiddenProps={{}}
      />

      <h3 id="parent-labels">All Labels</h3>
      <p>
        Use <code>labelMode="all"</code> to label both top-level groups and
        leaf cells. Parent labels appear as bold headers; leaf labels are
        centered in each cell. To give headers only to the department level,
        pass <code>{`paddingTop={(_, depth) => depth === 1 ? 18 : 0}`}</code>.
        A <code>nodeIcon</code> callback can return a pictogram for individual leaves,
        for example <code>{`d => d.name === "HR" ? { paths: ["M12 2L22 12L12 22L2 12Z"] } : null`}</code>.
        The default view box is 24 units square. The label sits below the icon when both fit.
      </p>

      <LiveExample
        frameProps={{
          data: sampleData,
          nodeIdAccessor: "name",
          valueAccessor: "value",
          colorBy: "name",
          labelMode: "all",
          padding: 3,
        }}
        type={Treemap}
        overrideProps={{
          data: "hierarchyData",
          colorBy: '"name"',
          labelMode: '"all"',
          padding: "3",
        }}
        hiddenProps={{}}
      />

      <h2 id="props">Props</h2>

      <PropTable componentName="Treemap" props={treemapProps} />

      {/* Graduating to the Frame */}
      <h2 id="graduating">When to Use the Frame</h2>

      <p>
        Use <Link to="/frames/network-frame">StreamNetworkFrame</Link> directly for custom node
        rendering, filtered nodes, or edge display, with{" "}
        <code>{`networkType={{ type: "treemap" }}`}</code>.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "24px" }}>
        <div>
          <h4 style={{ marginTop: 0, color: "var(--tier-charts)" }}>Chart (simple)</h4>
          <CodeBlock
            code={`import { Treemap } from "semiotic/network"

<Treemap
  data={hierarchyData}
  valueAccessor="value"
  colorBy="name"
  showLabels
/>`}
            language="jsx"
          />
        </div>
        <div>
          <h4 style={{ marginTop: 0, color: "var(--tier-frames)" }}>Frame (full control)</h4>
          <CodeBlock
            code={`import { StreamNetworkFrame } from "semiotic/network"

<StreamNetworkFrame
  edges={hierarchyData}
  networkType={{ type: "treemap" }}
  nodeIDAccessor="name"
  nodeStyle={d => ({
    fill: colorScale(d.name),
    stroke: "#fff"
  })}
  hierarchyChildren={d => d.children}
  hierarchySum={d => d.value}
  hoverAnnotation={true}
  size={[600, 600]}
/>`}
            language="jsx"
          />
        </div>
      </div>

      <h2 id="related">Related</h2>

      <ul>
        <li>
          <Link to="/charts/circle-pack">CirclePack</Link> — nested circles
          as an alternative hierarchical layout
        </li>
        <li>
          <Link to="/charts/tree-diagram">TreeDiagram</Link> — node-link
          diagrams for showing structural relationships
        </li>
        <li>
          <Link to="/frames/network-frame">StreamNetworkFrame</Link> — the
          underlying Frame with full control over every rendering detail
        </li>
      </ul>
    </PageLayout>
  )
}
