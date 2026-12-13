export type SignalAtom = string | boolean | number
export type Observation = SignalAtom | readonly SignalAtom[]
export type MetaphorRole = "shared" | "gained" | "lost" | "joint" | "missing"
export interface MetaphorTest {
  signals: Readonly<Record<string, readonly Observation[]>>
  source: readonly string[]
  target: readonly string[]
  questions: readonly { id: string, weight?: number, required?: boolean }[]
}
type ExamplePair = [number, number] | null
export interface MetaphorAssessment {
  classes: Record<"source" | "target" | "common" | "together", number[]>
  weightByRole: Record<MetaphorRole, number>
  blocked: string[]
  answers: {
    id: string, role: MetaphorRole, weight: number,
    from: ExamplePair, to: ExamplePair, together: ExamplePair,
    directFrom: boolean, directTo: boolean
  }[]
}
/** Compare exact finite observations over aligned cases. Each class is
 * represented by its first case index. A witness pair refutes recovery. */
export function assessMetaphor(test: MetaphorTest): MetaphorAssessment
