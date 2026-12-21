import type { MetaphorTest } from "./metaphors.mjs"
import type { TransferDiagnostic } from "./interop.mjs"

export interface EvidenceRequest {
  evidence: {
    /** Aligned observations, one value for each complete possible dataset. */
    signals: MetaphorTest["signals"]
    views: readonly {
      id: string
      shows: readonly string[]
      cost: number
      skills?: readonly string[]
    }[]
    questions: MetaphorTest["questions"]
    skills?: readonly string[]
    budget?: number
    /** Limit sufficiency to cases indistinguishable from this zero-based case. */
    caseIndex?: number
    /** On a tie, prefer a plan that preserves the same answers in every supplied case. */
    preferReusable?: boolean
  }
}
export interface EvidenceEngine {
  viewEvidence(signals: number[][], questions: number[][], current?: number): number[]
}
export interface EvidencePlan {
  views: string[]
  signals: string[]
  covered: string[]
  cost: number
  weight: number
}
export interface EvidenceWitness {
  question: string
  cases: [number, number]
}
export interface EvidenceMinimum {
  /** One smallest sufficient set. */
  signals: string[]
  /** Readings present in every sufficient set, including larger ones. */
  essential: string[]
}
export interface EvidenceChoice extends EvidencePlan {
  minimum: EvidenceMinimum
  catalogMinimum: EvidenceMinimum
  /** In-scope cases that need this view when all other chosen views stay visible. */
  necessary: (EvidenceWitness & { view: string, neededIn: number[] })[]
  cheaperRejected: number
  reuseFailure: EvidenceWitness | null
}
interface EvidenceSearch {
  diagnostics: []
  cases: number
  scope: "all" | "current"
  suggestions: EvidencePlan[]
  next: EvidencePlan | null
  lesson: (EvidencePlan & { skills: string[] }) | null
}
export type EvidenceResponse =
  | { diagnostics: TransferDiagnostic[], suggestions: [], best?: never }
  | (EvidenceSearch & { best: null, reason: "budget" | "skills" | "indistinguishable", witness: EvidenceWitness | null })
  | (EvidenceSearch & { best: EvidenceChoice })
