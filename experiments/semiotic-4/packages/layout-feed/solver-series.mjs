// The handbook reads these chart capabilities before any browser packages are built.
export const rowsAcross = new Set(["bump", "area", "difference", "stacked-area", "multi-axis-line"])
const seriesCharts = new Set([...rowsAcross, "grouped-bar", "stacked-bar", "likert", "swimlane", "pie", "donut", "funnel"])
export const hasSeriesKey = chart => seriesCharts.has(chart)
