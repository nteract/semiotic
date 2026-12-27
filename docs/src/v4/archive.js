// The published v3 schema and navigation are also used to assemble the v4
// handbook. Keep historical tools and stories in their original edition.
export const archiveCharts = new Map([
  ["PacketFlowChart", "/charts/packet-flow-chart"],
  ["ProcessFlowChart", "/charts/process-flow-chart"],
  ["FlowCircuitChart", "/charts/flow-circuit-chart"],
  ["ChainReactionChart", "/charts/chain-reaction-chart"],
  ["GauntletChart", "/charts/gauntlet-chart"]
])

export const archiveOnly = new Set([
  ...archiveCharts.values(), "/charts/physical-flow-chart",
  "/accessibility/anchoring-complex-charts",
  "/features/physics-process-guide", "/features/when-physics", "/dev/physics-frame",
  "/examples/chain-reaction", "/examples/flow-circuit", "/examples/not-in-my-backyard",
  "/examples/data-viz-for-dummies-6", "/examples/merge-pressure", "/examples/the-last-scarcity",
  "/examples/semiotic-standard", "/examples/novel-network-lab", "/examples/atlas-acceptance",
  "/examples/analyst-adventure"
])
