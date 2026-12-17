// Pinned positions isolate the effect of routing on a tightly grouped fan.
export const edgePortExample = {
  nodes: [
    { id: "Queue", x: 96, y: 120 },
    { id: "Email", x: 350, y: 46 },
    { id: "Search", x: 380, y: 120 },
    { id: "Archive", x: 350, y: 194 }
  ],
  edges: [
    { source: "Queue", target: "Email" },
    { source: "Queue", target: "Search" },
    { source: "Search", target: "Queue" },
    { source: "Queue", target: "Archive" },
    { source: "Queue", target: "Queue" }
  ],
  width: 480,
  height: 280,
  iterations: 0,
  nodeSize: 16,
  edgeWidth: 2,
  edgeColor: "#497ca0",
  edgeOpacity: 0.9,
  edgePortGap: 18,
  showLabels: true,
  nodeLabel: "id",
  description: "A queue sends jobs to three services. Search returns jobs to the queue, which also retries jobs itself."
}
