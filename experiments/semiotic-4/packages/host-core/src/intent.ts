/**
 * Intent types for the Semiotic 4 engines: what a chart is for, which
 * readings matter most, and who reads it.
 *
 * The engine reads an intent and reports what it did with it. Nothing here
 * parses or scores one. A host sends the authored intent with its request and
 * reads the receipt back, so every renderer and every framework agrees.
 */

/** A reading a chart can support: one of the ten frames. */
export type IntentReading =
  | "measurements" | "groups" | "sequences" | "connections" | "flows"
  | "hierarchies" | "places" | "dynamics" | "parts" | "distributions"

/** What a reader must be able to do: a reading, or telling marks apart. */
export type IntentAim = IntentReading | "separation"

/** One analytical task the chart serves. An ID the vocabulary does not know is carried and drives nothing. */
export interface PurposeIntent {
  id: string
  strength?: "primary" | "secondary"
  source?: "author" | "derived" | "model-proposal" | "import"
  rationale?: string
}

/** What the chart is for. An empty `intents` records that none is known. */
export interface IntentPurpose {
  intents: PurposeIntent[]
  communicativeAct?: string
  decisionContext?: string
  stakes?: "exploratory" | "informational" | "operational" | "high"
  allowedUses?: string[]
  prohibitedUses?: string[]
}

/** Who reads the chart. `familiarity` and `targets` are keyed by chart. */
export interface IntentAudience {
  name?: string
  /** 1 (unknown to the audience) to 5 (read without effort). */
  familiarity?: Record<string, 1 | 2 | 3 | 4 | 5>
  targets?: Record<string, { direction: "increase" | "decrease"; weight?: 1 | 2 | 3; reason?: string }>
  exposureLevel?: 0 | 1 | 2
  receptionModality?: "visual" | "screen-reader" | "sonified" | "agent"
}

/** The `intent` member of a chart request. */
export interface Intent {
  purpose?: IntentPurpose
  /** Aims in order, most important first. An unknown aim is refused. */
  priorities?: Array<IntentAim | { aim: IntentAim; rationale?: string }>
  audience?: IntentAudience
}

/**
 * What happened to one aim.
 *
 * - `set`: intent chose the value of at least one setting.
 * - `overridden`: the request set it too, and the request's value stands.
 * - `yielded`: a setting that takes one value serves this aim, and an earlier aim chose it.
 * - `manual`: a setting serves this aim and intent does not choose it on this chart.
 *   The value in force is shown, and the author can set it.
 * - `fixed`: the chart shows this reading and has no setting that trades it.
 * - `absent`: the chart has no evidence for this reading. `reason` says why.
 */
export type IntentStatus = "set" | "overridden" | "yielded" | "manual" | "fixed" | "absent"

/** A measure of the chosen drawing beside the best value known for it. Lower is better. */
export interface IntentMeasure {
  measure: string
  value: number
  /** The best value among the drawings compared, or a proved minimum.
   * Absent when nothing bounds this measure by itself. */
  best?: number
  /** The worst value among the drawings compared. */
  worst?: number
  /** `best` holds for every drawing, not only those compared. */
  proved?: true
}

export interface IntentAimReport {
  aim: IntentAim
  /** `stated` in `priorities`, or taken from the readings of a stated `task`. */
  from: "stated" | "task"
  task?: string
  status: IntentStatus
  rationale?: string
  reason?: string
  /** Each setting this aim chose, named as the request names it. */
  levers?: Array<{ setting: string; value: unknown }>
  measures?: IntentMeasure[]
  /** Present when every measure has a best value: `best` when none could be lower, `traded` otherwise. */
  outcome?: "best" | "traded"
}

/** What a chart did with an intent. Present only when the request stated one. */
export interface IntentReceipt {
  version: 1
  purpose: IntentPurpose
  /** Present when no analytical intent was stated: the purpose is unknown, not guessed. */
  fieldStatus?: { "purpose.intents": { status: "unknown" } }
  /** Stated intent IDs the vocabulary does not know. */
  unrecognised?: string[]
  /** The communicative act, as stated or as derived from the first recognised intent. */
  act?: { value: string; source: "stated" | "derived" }
  aims: IntentAimReport[]
  audience?: IntentAudience
  /** On an exact network profile: the total the profile minimised, the bound
   * it proved for every drawing, and whether the two meet. The values are the
   * profile's own `upperBound`, `lowerBound` and `optimal`. */
  objective?: { value: unknown; bound: unknown; proved: boolean }
}
