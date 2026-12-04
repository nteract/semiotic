import { answerChart, annotateChartAnswer, createChartConversation, observeChartAnswer, verifyChartAnswer,
  type AnswerOwner, type ChartAnswerRequest } from "@semiotic-experiment/communication"
import { mountChart, mountLine, mountConnectedScatterplot } from "@semiotic-experiment/static-host"
import { scatterAnnotations } from "@semiotic-experiment/static-host/scatter-annotations"
import { mountScatterplot, mountWorkerScatter } from "@semiotic-experiment/scatter-host"
import { mountHeatmap, mountHistogram, mountWaterfall, type LayoutChart, type NetworkChart } from "@semiotic-experiment/chart-feeds"
import type { SnapshotSession } from "@semiotic-experiment/snapshot"

export async function inspectMountedCharts(element: HTMLElement, snapshot: SnapshotSession, layout: LayoutChart, network: NetworkChart) {
  const request = { sourceId: "shift", question: { kind: "extreme", operation: "max", column: 1 } } satisfies ChartAnswerRequest
  const annotations = await scatterAnnotations([])
  const scatter = await mountScatterplot(element, {}, { annotations })
  const worker = mountWorkerScatter(element, { version: 2, plot: { width: 200, height: 100 }, capacity: 12 }, { annotations })
  const line = mountLine(element)
  const connected = mountConnectedScatterplot(element)
  const bars = mountChart(element, { version: 3, chart: "bar", plot: { width: 240, height: 80 }, rows: [] })
  const histogram = await mountHistogram(element)
  const heatmap = await mountHeatmap(element)
  const waterfall = await mountWaterfall(element)
  for (const owner of [scatter, worker, line, connected, bars]) {
    const annotated = await annotateChartAnswer(owner, request)
    const placed = await owner.annotationScene()
    if (placed.status === "available") placed.annotations.map(note => [note.origin, note.text])
    if (annotated.answer.chart) mountChart(element, annotated.answer.chart)
  }
  const readers: AnswerOwner[] = [line, connected, bars, scatter, worker, histogram, heatmap, waterfall, layout, network, snapshot]
  for (const reader of readers) {
    const answer = await observeChartAnswer(reader, request)
    const local = answerChart(await reader.semanticScene(0, 20), request)
    const conversation = createChartConversation(reader, request.sourceId)
    await conversation.ask(request.question)
    conversation.dispose()
    if (local.evidence.presentation && answer.evidence.observations) {
      const sameRevision: boolean = local.evidence.presentation.presentedRevision === answer.source.revision
      void sameRevision
    }
  }
  const saved = await observeChartAnswer(snapshot, request)
  const measures = []
  for (const descriptor of layout.readingCapabilities().measures) {
    const answer = await observeChartAnswer(layout.measure(descriptor.id), request)
    measures.push(answer.evidence.measure?.origin)
  }
  const children: string[] = network.containment("warehouse").children
  return { children, measures, verified: verifyChartAnswer(saved, snapshot.semanticScene(),
    { id: request.sourceId, generation: snapshot.state().generation }) }
}
