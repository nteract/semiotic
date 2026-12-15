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

const errorCodes: Partial<
  Record<BoundedRenderErrorCode, NativeMcpFrame["code"]>
> = {
  DEADLINE: "MCP_RENDER_TIMEOUT",
  CANCELLED: "MCP_RENDER_CANCELLED",
  OUTPUT_LIMIT: "OUTPUT_LIMIT_EXCEEDED",
  BUSY: "MCP_OPERATION_BUSY"
}

// One lazy pool per native engine. Both transports share the MCP admission
// limit, deadline and abort signal, including a derived answer on another engine.
const renderers = new Map<string, ReturnType<typeof createBoundedRenderer>>()
export async function renderNativeMcpChart(
  args: Record<string, unknown>,
  timeoutMs: number,
  maxOutputBytes: number,
  maxConcurrent: number,
  signal: AbortSignal
): Promise<NativeMcpFrame> {
  const deadline = performance.now() + timeoutMs
  const budget = AbortSignal.timeout(timeoutMs)
  const renderSignal = AbortSignal.any([signal, budget])
  function checkDeadline() {
    if (signal.aborted) throw new BoundedRenderError("CANCELLED", "Native render cancelled")
    if (performance.now() >= deadline || budget.aborted)
      throw new BoundedRenderError("DEADLINE", "Native render deadline exceeded")
  }
  function render(source: object, variable = "SEMIOTIC_STATIC_BINARY") {
    checkDeadline()
    const binary = process.env[variable]
    if (!binary || !isAbsolute(binary))
      throw Error("Native rendering requires an absolute " + variable + " path on the MCP server")
    let renderer = renderers.get(binary)
    if (!renderer) {
      renderer = createBoundedRenderer({ nativeBinary: binary, timeoutMs, maxOutputBytes, maxConcurrent })
      process.once("exit", renderer.close)
      renderers.set(binary, renderer)
    }
    return renderer.native(JSON.stringify(source), renderSignal)
  }
  try {
    checkDeadline()
    const plan = nativePlan(args)
    checkDeadline()
    if ("error" in plan) return { svg: null, error: plan.error }
    const { choice } = plan
    if ("table" in plan) return { svg: null, error: null, view: "table", table: plan.table, choice }
    const engine = plan.networkKind ? "SEMIOTIC_NETWORK_BINARY" :
      plan.component === "Scatterplot" ? "SEMIOTIC_SCATTER_BINARY" : "SEMIOTIC_STATIC_BINARY"
    const original = await render(plan.source, engine)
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
    return {
      svg: null,
      error: error instanceof Error ? error.message : "Native render failed",
      code
    }
  }
}
