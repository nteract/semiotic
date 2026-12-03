import type { AnswerCell, AnswerId, AnswerOwner, AnswerScene, ChartAnswer, ChartQuestion } from "./answer.mjs"
export interface ConversationTurn {
  id: number
  change: "initial" | "unchanged" | "revised" | "retracted" | "unavailable"
  previousRevision: number | null
  answer: ChartAnswer
}
export function createChartConversation(owner: AnswerOwner, sourceId: string,
  options?: {capacity?: number; pageSize?: number; maxRows?: number; signal?: AbortSignal}): {
  ask(question: ChartQuestion): Promise<ConversationTurn>
  refresh(id: number): Promise<ConversationTurn>
  history(): Array<{ id: number; answer: ChartAnswer }>
  dispose(): void
}
export interface ExternalFinding {
  provider: string; message: string; sourceId: string; revision: number | null; id: AnswerId; cells: [AnswerCell, AnswerCell]
}
export function bindExternalFinding(page: AnswerScene, sourceId: string, finding: ExternalFinding): {
  status: ChartAnswer["status"] | "source-matched" | "witness-mismatch"; provider: string; message: string;
  source?: ChartAnswer["source"]; citation: ChartAnswer["citations"][number] | null
}
