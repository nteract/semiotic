import type { MarkSet } from "./marks.js"

/** One catalog, one additive measure. Mark IDs describe the quantities a
 * reader can see, the questions to carry over and optional disclosures. */
export interface ViewComparison {
  marks: MarkSet
  shown: readonly string[]
  questions: readonly string[]
  annotations?: readonly string[]
}
export type Exchange = { record: number | string; delta: number }[]
export type Formula = {
  question: string
  status: "recoverable"
  terms: { mark: string; weight: number }[]
  divisor: number
}
export type Ambiguity = {
  question: string
  status: "ambiguous"
  exchange: Exchange
  difference: number
}
export interface ViewAnalogy {
  answers: (Formula | Ambiguity)[]
  /** Fewest offered marks needed to answer every question at once. */
  bridge: { annotations: string[]; answers: Formula[] } | null
  /** Any successful bridge must distinguish every one of these pairs. */
  obstructions: { question: string; exchange: Exchange; breaks: string[] }[]
}

type Decision = { status: "recoverable"; weights: number[]; divisor: number } |
  { status: "ambiguous"; exchange: number[]; difference: number }
export type CompareViews = (request: {
  op: "compareViews"; shown: number[][]; questions: number[][]; annotations: number[][]
}) => {
  answers: Decision[]
  bridge: { annotations: number[]; answers: Extract<Decision, { status: "recoverable" }>[] } | null
  obstructions: { question: number; exchange: number[]; breaks: number[] }[]
}

export function compareViews(query: CompareViews, { marks, shown, questions, annotations = [] }: ViewComparison): ViewAnalogy {
  function check(keys: readonly string[], limit: number) {
    if (!Array.isArray(keys) || keys.length > limit || new Set(keys).size !== keys.length ||
        ![...keys].every(k => typeof k === "string" && k.trim())) throw TypeError("Expected distinct mark IDs within the view limit")
  }
  check(shown, 24)
  check(questions, 16)
  check(annotations, 6)
  if (!questions.length) throw TypeError("Specify at least one question")
  if (annotations.some(k => shown.includes(k))) throw TypeError("Annotation already shown")

  // Align the entire catalog once. Numeric and string IDs stay distinct.
  // Check the underlying leaf declarations, including those behind notes.
  const cells = new Map<string | number, number>()
  const seen = new Set<string>()
  const pending = [...shown, ...questions, ...annotations].reverse()
  while (pending.length) {
    const id = pending.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    const mark = marks.get(id)
    if (mark.kind === "reading") {
      const key = mark.members[0]
      if (cells.has(key) && cells.get(key) !== mark.value) throw Error("Conflicting values for one source cell")
      cells.set(key, mark.value)
      if (cells.size > 64) throw RangeError("Compare at most 64 source cells")
    } else {
      for (let i = mark.subjects.length - 1; i >= 0; i--) pending.push(mark.subjects[i])
    }
  }
  const keys = [...cells.keys()]
  function row(id: string) {
    const { members, coefficients } = marks.get(id)
    if (!coefficients || members.length !== coefficients.length || !coefficients.every(Number.isSafeInteger) ||
        members.some(m => !cells.has(m))) throw Error("Expected aligned integer coefficients")
    const values = new Map(members.map((m, i) => [m, coefficients[i]]))
    return keys.map(k => values.get(k) ?? 0)
  }
  const result = query({ op: "compareViews", shown: shown.map(row), questions: questions.map(row), annotations: annotations.map(row) })
  const exchange = (delta: number[]) => delta.flatMap((v, i) => v ? [{ record: keys[i], delta: v }] : [])
  const names = (indices: number[]) => indices.map(i => annotations[i])
  const formula = (visible: readonly string[], answer: Extract<Decision, { status: "recoverable" }>, i: number): Formula => ({
    question: questions[i], status: "recoverable", divisor: answer.divisor,
    terms: answer.weights.flatMap((weight, j) => weight ? [{ mark: visible[j], weight }] : [])
  })
  const added = result.bridge ? names(result.bridge.annotations) : []
  return {
    answers: result.answers.map((a, i) => a.status === "recoverable" ? formula(shown, a, i) : {
      question: questions[i], status: a.status, exchange: exchange(a.exchange), difference: a.difference
    }),
    bridge: result.bridge && { annotations: added,
      answers: result.bridge.answers.map((a, i) => formula([...shown, ...added], a, i)) },
    obstructions: result.obstructions.map(o => ({
      question: questions[o.question], exchange: exchange(o.exchange), breaks: names(o.breaks)
    }))
  }
}
