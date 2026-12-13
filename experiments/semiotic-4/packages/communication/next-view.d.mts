import type { MetaphorAssessment, MetaphorTest } from "./metaphors.mjs"
import type { TransferDiagnostic } from "./interop.mjs"
export interface ViewChoice {
  id: string
  signals: readonly string[]
  cost?: number
  requires?: readonly string[]
  /** Additional effort to keep the source. Omit when pairing is unavailable. */
  pairCost?: number
  lesson?: { anchor: string; teaches: readonly string[] }
}
export interface MetaphorOptions {
  metaphor: Pick<MetaphorTest, "signals" | "source"> & {
    questions: readonly (MetaphorTest["questions"][number] & { directWeight?: number })[]
    candidates: readonly ViewChoice[]
    literacy?: readonly string[]
    budget?: number
  }
}
export interface NextView {
  id: string | null
  mode: "stay" | "replace" | "pair"
  score: number
  cost: number
  direct: number
  needs: string[]
  overBudget: boolean
  assessment: MetaphorAssessment
  /** What the candidate on its own would retain or lose. */
  solo: MetaphorAssessment
}
export interface MetaphorResponse {
  suggestions: NextView[]
  rejected: NextView[]
  diagnostics: TransferDiagnostic[]
}
