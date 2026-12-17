import React, { useRef, useEffect } from "react"
import { ForceDirectedGraph } from "semiotic/network"
import { edgePortExample } from "./edgePortExample"

import ComponentMeta from "../../components/ComponentMeta"
import PropTable from "../../components/PropTable"
import LiveExample from "../../components/LiveExample"
import CodeBlock from "../../components/CodeBlock"
import PageLayout from "../../components/PageLayout"
import ChartGrounding from "../../components/ChartGrounding"
import StreamingToggle from "../../components/StreamingToggle"
import StreamingDemo from "../../components/StreamingDemo"
import { Link } from "react-router-dom"

// Sample data

const nodeData = [
  { id: "Alice", group: "Engineering" },
  { id: "Bob", group: "Engineering" },
  { id: "Carol", group: "Design" },
  { id: "Dave", group: "Design" },
  { id: "Eve", group: "Marketing" },
  { id: "Frank", group: "Marketing" },
  { id: "Grace", group: "Engineering" },
  { id: "Heidi", group: "Product" },
]

const edgeData = [
  { source: "Alice", target: "Bob" },
  { source: "Alice", target: "Carol" },
  { source: "Bob", target: "Grace" },
  { source: "Carol", target: "Dave" },
  { source: "Dave", target: "Eve" },
  { source: "Eve", target: "Frank" },
  { source: "Frank", target: "Heidi" },
  { source: "Heidi", target: "Alice" },
  { source: "Grace", target: "Carol" },
  { source: "Bob", target: "Heidi" },
]

const sizedNodeData = [
  { id: "Alice", group: "Engineering", connections: 3 },
  { id: "Bob", group: "Engineering", connections: 3 },
  { id: "Carol", group: "Design", connections: 3 },
  { id: "Dave", group: "Design", connections: 2 },
  { id: "Eve", group: "Marketing", connections: 2 },
  { id: "Frank", group: "Marketing", connections: 2 },
  { id: "Grace", group: "Engineering", connections: 2 },
  { id: "Heidi", group: "Product", connections: 3 },
]

// Props definition for PropTable

const forceDirectedGraphProps = [
  { name: "nodes", type: "array", required: true, default: null, description: "Array of node objects. Each node should have an id property." },
  { name: "edges", type: "array", required: true, default: null, description: "Array of edge objects connecting nodes via source and target properties." },
  { name: "nodeIDAccessor", type: "string | function", required: false, default: '"id"', description: "Field name or function to access node IDs." },
  { name: "sourceAccessor", type: "string | function", required: false, default: '"source"', description: "Field name or function to access edge source IDs." },
  { name: "targetAccessor", type: "string | function", required: false, default: '"target"', description: "Field name or function to access edge target IDs." },
  { name: "nodeLabel", type: "string | function", required: false, default: null, description: "Field name or function to determine node labels." },
  { name: "colorBy", type: "string | function", required: false, default: null, description: "Field name or function to determine node color." },
  { name: "colorScheme", type: "string | array", required: false, default: '"category10"', description: "Color scheme name or custom colors array." },
  { name: "nodeSize", type: "number | string | function", required: false, default: "8", description: "Fixed size, field name, or function to determine node radius." },
  { name: "nodeSizeRange", type: "[number, number]", required: false, default: "[5, 20]", description: "Min and max radius for nodes when using dynamic sizing." },
  { name: "edgeWidth", type: "number | string | function", required: false, default: "1", description: "Fixed width, field name, or function to determine edge stroke width." },
  { name: "edgeColor", type: "string", required: false, default: '"#999"', description: "Stroke color applied to edges." },
  { name: "edgeOpacity", type: "number", required: false, default: "0.6", description: "Opacity applied to edges." },
  { name: "edgePortGap", type: "number", required: false, description: "Minimum angle between edge ends in degrees. Positive values route links to the node boundary." },
  { name: "iterations", type: "number", required: false, default: "300", description: "Number of force simulation iterations. Higher values produce more stable layouts." },
  { name: "forceStrength", type: "number", required: false, default: "0.1", description: "Strength of the force simulation. Lower values create looser layouts." },
  { name: "layoutExecution", type: '"auto" | "worker" | "sync"', required: false, default: '"auto"', description: "Run layout synchronously, in a Web Worker, or automatically choose based on estimated graph cost." },
  { name: "layoutLoadingContent", type: "ReactNode | false", required: false, default: null, description: "Custom content shown in the chart slot while worker layout is pending." },
  { name: "onLayoutStateChange", type: "function", required: false, default: null, description: "Called with pending, ready, or error when internally managed layout changes state." },
  { name: "showLabels", type: "boolean", required: false, default: "false", description: "Show text labels on each node." },
  { name: "enableHover", type: "boolean", required: false, default: "true", description: "Enable hover annotations on nodes." },
  { name: "showLegend", type: "boolean", required: false, default: "true (when colorBy set)", description: "Show a legend. Defaults to true when colorBy is specified." },
  { name: "tooltip", type: "object | function", required: false, default: null, description: "Tooltip configuration or render function." },
  { name: "width", type: "number", required: false, default: "600", description: "Chart width in pixels." },
  { name: "height", type: "number", required: false, default: "600", description: "Chart height in pixels." },
  { name: "margin", type: "object", required: false, default: "{ top: 40, bottom: 40, left: 40, right: 40 }", description: "Primary/mobile layout padding without Cartesian axis gutters. Titles and legends reserve additional space; context and sparkline use compact insets." },
  { name: "title", type: "string", required: false, default: null, description: "Chart title displayed at the top." },
  { name: "perspective", type: "string | object", required: false, default: '"flat"', description: <>{'Parallel projection applied after layout: "isometric", "pixel", "dimetric", "military", "cabinet", or a config object (elevation, ground grid/plate, regions, edges.route, labels, transition). Nodes stay upright (optionally as isometric glyphs) and edges lie on the ground. Layout is unchanged; tooltips and keyboard focus follow the projected marks. Use for categorical or topological positions, not measured ones.'} <Link to="/features/perspective">See Perspective</Link>.</> },
  { name: "frameProps", type: "object", required: false, default: null, description: "Additional StreamNetworkFrame props for advanced customization. Escape hatch to the full Frame API." },
]

// Streaming demo

const streamingForceNames = ["Alice", "Bob", "Carol", "Dave", "Eve", "Frank", "Grace", "Heidi"]

const streamingForceCode = `import { useRef, useEffect } from "react"
import { ForceDirectedGraph } from "semiotic"

const names = ["Alice", "Bob", "Carol", "Dave", "Eve", "Frank", "Grace", "Heidi"]

function StreamingForce() {
  const chartRef = useRef()
  const indexRef = useRef(0)

  useEffect(() => {
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        chartRef.current.push({
          source: names[i % names.length],
          target: names[(i + 1 + Math.floor(Math.random() * 3)) % names.length],
          value: 1,
        })
      }
    }, 800)
    return () => clearInterval(id)
  }, [])

  return (
    <ForceDirectedGraph
      ref={chartRef}
      width={600}
      height={400}
      enableHover
      frameProps={{
        pulse: { duration: 800, color: "rgba(100,200,255,0.8)", glowRadius: 6 },
        staleness: { threshold: 3000, dimOpacity: 0.4, showBadge: true },
      }}
    />
  )
}`

function StreamingForceDemo({ width }) {
  const chartRef = useRef()
  const indexRef = useRef(0)

  useEffect(() => {
    const id = setInterval(() => {
      if (chartRef.current) {
        const i = indexRef.current++
        chartRef.current.push({
          source: streamingForceNames[i % streamingForceNames.length],
          target: streamingForceNames[(i + 1 + Math.floor(Math.random() * 3)) % streamingForceNames.length],
          value: 1,
        })
      }
    }, 800)
    return () => clearInterval(id)
  }, [])

  return (
    <ForceDirectedGraph
      ref={chartRef}
      width={width}
      height={400}
      enableHover
      frameProps={{
        pulse: { duration: 800, color: "rgba(100,200,255,0.8)", glowRadius: 6 },
        staleness: { threshold: 3000, dimOpacity: 0.4, showBadge: true },
      }}
    />
  )
}

// Component

export default function ForceDirectedGraphPage() {
  return (
    <PageLayout
      title="ForceDirectedGraph"
      tier="charts"
      breadcrumbs={[
        { label: "Charts", path: "/charts" },
        { label: "Network", path: "/charts" },
        { label: "ForceDirectedGraph", path: "/charts/force-directed-graph" },
      ]}
      prevPage={{ title: "Dot Plot", path: "/charts/dot-plot" }}
      nextPage={{ title: "Chord Diagram", path: "/charts/chord-diagram" }}
    >
      <ComponentMeta
        componentName="ForceDirectedGraph"
        importStatement='import { ForceDirectedGraph } from "semiotic"'
        tier="charts"
        wraps="StreamNetworkFrame"
        wrapsPath="/frames/network-frame"
        related={[
          { name: "ChordDiagram", path: "/charts/chord-diagram" },
          { name: "SankeyDiagram", path: "/charts/sankey-diagram" },
          { name: "TreeDiagram", path: "/charts/tree-diagram" },
          { name: "StreamNetworkFrame", path: "/frames/network-frame" },
        ]}
      />

      <p>
        ForceDirectedGraph visualizes network relationships by simulating
        physical forces that push and pull connected nodes into a stable layout.
        Pass your nodes and edges, optionally map color and size to data fields,
        and the component supplies the interactive layout, hover annotations,
        and legends.
      </p>

      {/* Quick Start */}
      <ChartGrounding component="ForceDirectedGraph" />

      <h2 id="quick-start">Quick Start</h2>

      <p>
        The simplest force-directed graph requires just <code>nodes</code> and{" "}
        <code>edges</code>.
      </p>

      <StreamingToggle
        staticContent={
          <LiveExample
            frameProps={{
              nodes: nodeData,
              edges: edgeData,
            }}
            type={ForceDirectedGraph}
            startHidden={false}
            overrideProps={{
              nodes: `[
  { id: "Alice", group: "Engineering" },
  { id: "Bob", group: "Engineering" },
  { id: "Carol", group: "Design" },
  // ...more nodes
]`,
              edges: `[
  { source: "Alice", target: "Bob" },
  { source: "Alice", target: "Carol" },
  // ...more edges
]`,
            }}
            hiddenProps={{}}
          />
        }
        streamingContent={
          <StreamingDemo
            renderChart={(w) => <StreamingForceDemo width={w} />}
            code={streamingForceCode}
          />
        }
      />

      <h2 id="examples">Examples</h2>

      <h3 id="color-by-group">Colored by Group</h3>
      <p>
        Use <code>colorBy</code> to color nodes by a categorical field. A
        legend is displayed automatically when <code>colorBy</code> is set.
      </p>

      <LiveExample
        frameProps={{
          nodes: nodeData,
          edges: edgeData,
          colorBy: "group",
        }}
        type={ForceDirectedGraph}
        overrideProps={{
          nodes: "nodeData",
          edges: "edgeData",
          colorBy: '"group"',
        }}
        hiddenProps={{}}
      />

      <h3 id="sized-nodes">Dynamic Node Sizing</h3>
      <p>
        Map <code>nodeSize</code> to a data field and control the range with{" "}
        <code>nodeSizeRange</code>. Combined with <code>colorBy</code> and{" "}
        <code>showLabels</code>, this creates a rich overview of your network.
      </p>

      <LiveExample
        frameProps={{
          nodes: sizedNodeData,
          edges: edgeData,
          colorBy: "group",
          nodeSize: "connections",
          nodeSizeRange: [5, 20],
          showLabels: true,
          nodeLabel: "id",
        }}
        type={ForceDirectedGraph}
        overrideProps={{
          nodes: `[
  { id: "Alice", group: "Engineering", connections: 3 },
  { id: "Bob", group: "Engineering", connections: 3 },
  // ...nodes with connections field
]`,
          edges: "edgeData",
          colorBy: '"group"',
          nodeSize: '"connections"',
          nodeSizeRange: "[5, 20]",
          showLabels: "true",
          nodeLabel: '"id"',
        }}
        hiddenProps={{}}
      />

      <h3 id="edge-ports">Spread links around a node</h3>
      <p>
        Set <code>edgePortGap</code> in degrees to separate nearby links. Follow the
        two paths between Queue and Search. The retry loop takes two more positions
        on the same boundary. The gap shrinks when the ends would fill a circle.
        Moving nodes can exchange positions as their directions cross.
      </p>
      <div data-testid="edge-ports" style={{ maxWidth: "100%", overflowX: "auto" }}>
        <ForceDirectedGraph {...edgePortExample} frameProps={{ renderAs: "svg" }} />
      </div>
      <CodeBlock language="jsx" code={`import { ForceDirectedGraph } from "semiotic/network"

<ForceDirectedGraph
  nodes={${JSON.stringify(edgePortExample.nodes)}}
  edges={${JSON.stringify(edgePortExample.edges)}}
  width={480} height={280} iterations={0}
  nodeSize={16} edgeWidth={2} edgePortGap={${edgePortExample.edgePortGap}}
  showLabels nodeLabel="id"
/>`} />
      <p>
        <code>OrbitDiagram</code> accepts the same option. For a custom layout,
        pass a circle or centered box and the outgoing angles in radians to{" "}
        <code>spreadEdgePorts(node, angles, {edgePortExample.edgePortGap})</code> from <code>semiotic/recipes</code>.
        The returned points and angles follow the input order.
      </p>

      <h3 id="custom-forces">Custom Force Strength</h3>
      <p>
        Adjust <code>iterations</code> and <code>forceStrength</code> to
        control the layout density. Lower force strength produces a looser,
        more spread-out graph.
      </p>
      <p>
        The layout uses degree-aware repulsion, degree-normalized link
        attraction, and radius-aware collision. It produces a stable static
        result without requiring a continuously running interactive simulation.
      </p>

      <LiveExample
        frameProps={{
          nodes: nodeData,
          edges: edgeData,
          colorBy: "group",
          iterations: 500,
          forceStrength: 0.02,
          edgeColor: "#ccc",
          edgeOpacity: 0.4,
        }}
        type={ForceDirectedGraph}
        overrideProps={{
          nodes: "nodeData",
          edges: "edgeData",
          colorBy: '"group"',
          iterations: "500",
          forceStrength: "0.02",
          edgeColor: '"#ccc"',
          edgeOpacity: "0.4",
        }}
        hiddenProps={{}}
      />

      <h3 id="layout-execution">Layout Execution and Loading</h3>
      <p>
        <code>layoutExecution=&quot;auto&quot;</code> keeps small graphs and server
        rendering synchronous, but moves more expensive layouts to a Web
        Worker. While a cold worker layout is pending, the chart reserves its
        dimensions and displays a loading placeholder. Set{" "}
        <code>layoutExecution=&quot;sync&quot;</code> for environments that cannot serve
        the packaged worker asset, or <code>&quot;worker&quot;</code> to force the
        asynchronous path.
      </p>
      <CodeBlock
        code={`<ForceDirectedGraph
  nodes={networkNodes}
  edges={networkEdges}
  layoutExecution="auto"
  layoutLoadingContent={<NetworkSkeleton />}
  onLayoutStateChange={(state) => setLayoutState(state)}
/>`}
        language="jsx"
      />
      <p>
        Worker execution requires the package&apos;s{" "}
        <code>forceLayoutWorker.js</code> asset to be emitted by your bundler.
        Content Security Policy deployments should allow same-origin workers
        with <code>worker-src &apos;self&apos;</code>. If worker construction
        or execution fails, Semiotic still renders using the synchronous
        layout path.
      </p>

      <h2 id="props">Props</h2>

      <PropTable componentName="ForceDirectedGraph" props={forceDirectedGraphProps} />

      {/* Graduating to the Frame */}
      <h2 id="graduating">When to Use the Frame</h2>

      <p>
        Use <Link to="/frames/network-frame">StreamNetworkFrame</Link> directly for custom node
        icons, complex interactions, or advanced force parameters. <code>ForceDirectedGraph</code>{" "}
        delegates to a configured <code>StreamNetworkFrame</code>.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "24px" }}>
        <div>
          <h4 style={{ marginTop: 0, color: "var(--tier-charts)" }}>Chart (simple)</h4>
          <CodeBlock
            code={`import { ForceDirectedGraph } from "semiotic"

<ForceDirectedGraph
  nodes={networkNodes}
  edges={networkEdges}
  colorBy="group"
  nodeSize="connections"
  showLabels={true}
  nodeLabel="id"
/>`}
            language="jsx"
          />
        </div>
        <div>
          <h4 style={{ marginTop: 0, color: "var(--tier-frames)" }}>Frame (full control)</h4>
          <CodeBlock
            code={`import { StreamNetworkFrame } from "semiotic/network"

<StreamNetworkFrame
  chartType="force"
  nodes={networkNodes}
  edges={networkEdges}
  nodeIDAccessor="id"
  sourceAccessor="source"
  targetAccessor="target"
  iterations={300}
  forceStrength={0.1}
  nodeSize={d => sizeScale(d.connections)}
  nodeStyle={d => ({
    fill: colorScale(d.group),
    cursor: "pointer"
  })}
  edgeStyle={() => ({ stroke: "#999", opacity: 0.6 })}
  nodeLabel={d => d.id}
  enableHover={true}
  customClickBehavior={d => openNodeDetails(d)}
  size={[600, 600]}
/>`}
            language="jsx"
          />
        </div>
      </div>

      <p>
        The <code>frameProps</code> prop on ForceDirectedGraph lets you pass any
        StreamNetworkFrame prop without fully graduating:
      </p>

      <CodeBlock
        code={`// Use frameProps as an escape hatch
<ForceDirectedGraph
  nodes={nodes}
  edges={edges}
  colorBy="group"
  frameProps={{
    nodeStyle: () => ({ fill: "gold", stroke: "black" }),
    nodeSize: 10,
    annotations: [
      { type: "node", id: "Alice", label: "Key Person" }
    ]
  }}
/>`}
        language="jsx"
      />

      <h2 id="related">Related</h2>

      <ul>
        <li>
          <Link to="/charts/chord-diagram">ChordDiagram</Link> — circular layout
          for showing flow between entities
        </li>
        <li>
          <Link to="/charts/sankey-diagram">SankeyDiagram</Link> — flow diagram
          showing magnitude of movement between nodes
        </li>
        <li>
          <Link to="/charts/tree-diagram">TreeDiagram</Link> — hierarchical
          layouts for tree-structured data
        </li>
        <li>
          <Link to="/frames/network-frame">StreamNetworkFrame</Link> — the underlying
          Frame with full control over every rendering detail
        </li>
        <li>
          <Link to="/features/tooltips">Tooltips</Link> — custom tooltip content
          and positioning
        </li>
      </ul>
    </PageLayout>
  )
}
