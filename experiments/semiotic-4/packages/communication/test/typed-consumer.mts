import {
  rankInsightViews, annotateChartAnswer, answerChart, bindExternalFinding, chartCapabilities, createChartConversation,
  describeFrameReadings, frameCapabilities, observeChartAnswer, resolveAnswerAnnotation, verifyChartAnswer,
  type AnswerScene, type ChartAnswerRequest
} from "@semiotic-experiment/communication"
import { assessMetaphor, chartFromArrow, suggestChartViews, translateChart, type DecodedArrowTable } from "@semiotic-experiment/communication/interop"

export function nextReading() {
  const plan = suggestChartViews({ metaphor: {
    signals: { x: [0, 0, 1], y: [0, 1, 1] }, source: ["x"],
    questions: [{ id: "x", required: true }, { id: "y" }],
    candidates: [{ id: "second", signals: ["y"], pairCost: 0 }]
  } })
  return plan.suggestions[0]?.assessment.answers
}

export function compareBalances() {
  const result = assessMetaphor({
    signals: { gap: [2, 2, 1], close: [4, 5, 3] }, source: ["gap"], target: ["close"],
    questions: [{ id: "close", required: true }]
  })
  const pair: [number, number] | null = result.answers[0].from
  return { pair, gained: result.weightByRole.gained }
}

export async function readWarehouse(
  owner: Parameters<typeof annotateChartAnswer>[0],
  page: AnswerScene, table: DecodedArrowTable
) {
  const request = { sourceId: "warehouse", question: { kind: "lookup", id: "east" } } satisfies ChartAnswerRequest
  const projected = chartFromArrow(table, { chart: "bar", fields: { id: "key", category: "region", value: "flow" } })
  if (projected.status === "refused") return projected.diagnostics
  const wire = translateChart({ from: "semiotic-static", to: "semiotic-json", input: projected.artifact })
  if (wire.status === "refused") return wire.lossReport
  const serialized: string = wire.artifact
  const suggested = suggestChartViews({ intent: "lookup", fields: { id: "id", value: "flow" },
    rows: [{ id: "east", flow: 3 }], audience: "screen-reader" }).suggestions[0]
  const suggestedRows = suggested.component === "Table" ? suggested.table.rows : suggested.request.rows
  const local = answerChart(page, request)
  const answer = await observeChartAnswer(owner, request)
  const annotations = await annotateChartAnswer(owner, request)
  const conversation = createChartConversation(owner, request.sourceId)
  const turn = await conversation.ask(request.question)
  await conversation.refresh(turn.id)
  conversation.dispose()
  const finding = bindExternalFinding(page, request.sourceId, { provider: "warehouse", message: "Count verified",
    sourceId: request.sourceId, revision: page.sourceRevision, id: "east", cells: ["East", 3] })
  return { serialized, suggestedRows, finding, annotations, notes: resolveAnswerAnnotation(answer, page, request.sourceId),
    verified: verifyChartAnswer(local, page, request.sourceId), charts: chartCapabilities(), frames: frameCapabilities(),
    readings: describeFrameReadings({ version: 1, origin: "declared", layers: [], matches: [] }) }
}

export function rankPanels() {
  const result = rankInsightViews({
    claims: [{ id: "sales", key: "April", requires: ["value"], strength: 4 }],
    views: [{ id: "bars", cost: 2, shows: ["value"], skills: [] }],
    visit: { weights: { sales: 5 }, skills: [], budget: 3 }, previous: ["line"], required: ["sales"]
  })
  return result.best?.answerLoss
}
