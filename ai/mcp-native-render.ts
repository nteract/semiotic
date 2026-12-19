import { isAbsolute } from "node:path"
import {
  BoundedRenderError,
  createBoundedRenderer,
  type BoundedRenderErrorCode
} from "semiotic/server/node"
import type { RenderEvidence } from "semiotic/server"
import { answerChart, type AnswerScene, type ChartAnswer, type ChartAnswerRequest } from "../experiments/semiotic-4/packages/communication/answer.mjs"

import { nativePlan, type NativeChoice } from "./mcp-native-input"
import type { SuggestedTable } from "../experiments/semiotic-4/packages/communication/interop.mjs"

export type NativeMcpFrame = {
  svg: string | null
  error: string | null
  code?:
    | "MCP_RENDER_TIMEOUT"
    | "MCP_RENDER_CANCELLED"
    | "MCP_OPERATION_BUSY"
    | "OUTPUT_LIMIT_EXCEEDED"
  evidence?: RenderEvidence
  semanticScene?: Record<string, unknown>
  chartAnswer?: ChartAnswer
  choice?: NativeChoice
  table?: SuggestedTable
  view?: "table" | "source" | "answer-chart" | "text"
}

/** What the server may log about an engine that stopped. Its stderr is free
 * text, so only the kind of stop and a panic's source location are kept. */
export type NativeFault = {
  engine: "static" | "scatter" | "network"
  fault: "panic" | "start" | "exit"
  location?: string
}

const engines = {
  SEMIOTIC_STATIC_BINARY: "static",
  SEMIOTIC_SCATTER_BINARY: "scatter",
  SEMIOTIC_NETWORK_BINARY: "network"
} as const

export function describeNativeFault(
  diagnostic: string,
  engine: NativeFault["engine"]
): NativeFault {
  if (diagnostic.startsWith("The native renderer could not start")) return { engine, fault: "start" }
  const panic = /panicked at ([^\s:]+\.rs:\d+:\d+)/.exec(diagnostic)
  return panic ? { engine, fault: "panic", location: panic[1] } : { engine, fault: "exit" }
}

const errorCodes: Partial<
  Record<BoundedRenderErrorCode, NativeMcpFrame["code"]>
> = {
  DEADLINE: "MCP_RENDER_TIMEOUT",
  CANCELLED: "MCP_RENDER_CANCELLED",
  OUTPUT_LIMIT: "OUTPUT_LIMIT_EXCEEDED",
  BUSY: "MCP_OPERATION_BUSY"
}

// One lazy pool per native engine and set of limits. Both transports share the
// MCP admission limit, deadline and abort signal, including a derived answer on
// another engine. The limits are server configuration, so one set is the rule;
// a second set gets a pool of its own instead of inheriting the first.
const renderers = new Map<string, ReturnType<typeof createBoundedRenderer>>()
export async function renderNativeMcpChart(
  args: Record<string, unknown>,
  timeoutMs: number,
  maxOutputBytes: number,
  maxConcurrent: number,
  signal: AbortSignal,
  /** Told when an engine stops without a reply. Never part of the reply itself. */
  onFault?: (fault: NativeFault) => void
): Promise<NativeMcpFrame> {
  const deadline = performance.now() + timeoutMs
  const budget = AbortSignal.timeout(timeoutMs)
  const renderSignal = AbortSignal.any([signal, budget])
  function checkDeadline() {
    if (signal.aborted) throw new BoundedRenderError("CANCELLED", "Native render cancelled")
    if (performance.now() >= deadline || budget.aborted)
      throw new BoundedRenderError("DEADLINE", "Native render deadline exceeded")
  }
  let engine: NativeFault["engine"] = "static"
  function render(source: object, variable: keyof typeof engines = "SEMIOTIC_STATIC_BINARY") {
    checkDeadline()
    const binary = process.env[variable]
    if (!binary || !isAbsolute(binary))
      throw Error("Native rendering requires an absolute " + variable + " path on the MCP server")
    const key = [binary, timeoutMs, maxOutputBytes, maxConcurrent].join("\n")
    let renderer = renderers.get(key)
    if (!renderer) {
      const created = createBoundedRenderer({ nativeBinary: binary, timeoutMs, maxOutputBytes, maxConcurrent })
      process.once("exit", () => { void created.close() })
      renderers.set(key, renderer = created)
    }
    engine = engines[variable]
    return renderer.native(JSON.stringify(source), renderSignal)
  }
  try {
    checkDeadline()
    const plan = nativePlan(args)
    checkDeadline()
    if ("error" in plan) return { svg: null, error: plan.error }
    const { choice } = plan
    if ("table" in plan) return { svg: null, error: null, view: "table", table: plan.table, choice }
    const variable = plan.networkKind ? "SEMIOTIC_NETWORK_BINARY" :
      plan.component === "Scatterplot" ? "SEMIOTIC_SCATTER_BINARY" : "SEMIOTIC_STATIC_BINARY"
    const original = await render(plan.source, variable)
    checkDeadline()
    if ((original.semanticScene.evidence as { component?: string } | undefined)?.component !== (plan.networkKind ?? plan.component))
      return { svg: null, error: "Native evidence does not match the requested component" }
    if (choice?.reversal && original.evidence.direction?.status === "withheld") {
      choice.caveats = [...choice.caveats,
        "This path has no readable direction cue at this size. Read choice.reversal.observed for the final step."]
    }
    if (args.nativeAnswer === undefined) {
      return { ...original, choice, error: null }
    }
    const answer = answerChart(original.semanticScene as unknown as AnswerScene, args.nativeAnswer as ChartAnswerRequest)
    checkDeadline()
    if (args.nativeView === "answer-chart") {
      if (!answer.chart) return { svg: null, error: null, choice, chartAnswer: answer, view: "text" }
      const visual = await render(answer.chart)
      checkDeadline()
      return { ...visual, choice, chartAnswer: answer, view: "answer-chart", error: null }
    }
    return { ...original, choice, chartAnswer: answer, view: "source", error: null }
  } catch (error) {
    if (budget.aborted && !signal.aborted)
      return { svg: null, error: "Native render deadline exceeded", code: "MCP_RENDER_TIMEOUT" }
    const code =
      error instanceof BoundedRenderError ? errorCodes[error.code] : undefined
    // The reply keeps the fixed sentence. Why the engine stopped goes to the log.
    if (error instanceof BoundedRenderError && error.diagnostic) {
      try { onFault?.(describeNativeFault(error.diagnostic, engine)) } catch { /* logging never changes a reply */ }
    }
    return {
      svg: null,
      error: error instanceof Error ? error.message : "Native render failed",
      code
    }
  }
}
