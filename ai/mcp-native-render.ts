import { isAbsolute } from "node:path"
import {
  BoundedRenderError,
  createBoundedRenderer,
  type BoundedRenderErrorCode
} from "semiotic/server/node"
import type { RenderEvidence } from "semiotic/server"
import { answerChart, type AnswerScene, type ChartAnswer, type ChartAnswerRequest } from "../experiments/semiotic-4/packages/communication/answer.mjs"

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
  view?: "source" | "answer-chart" | "text"
}

const errorCodes: Partial<
  Record<BoundedRenderErrorCode, NativeMcpFrame["code"]>
> = {
  DEADLINE: "MCP_RENDER_TIMEOUT",
  CANCELLED: "MCP_RENDER_CANCELLED",
  OUTPUT_LIMIT: "OUTPUT_LIMIT_EXCEEDED",
  BUSY: "MCP_OPERATION_BUSY"
}

// One lazy process pool for the parent MCP process, shared by HTTP and stdio requests.
let renderer: ReturnType<typeof createBoundedRenderer> | undefined
export async function renderNativeMcpChart(
  args: Record<string, unknown>,
  timeoutMs: number,
  maxOutputBytes: number,
  maxConcurrent: number,
  signal: AbortSignal
): Promise<NativeMcpFrame> {
  const binary = process.env.SEMIOTIC_STATIC_BINARY
  if (!binary || !isAbsolute(binary))
    return {
      svg: null,
      error:
        "Native rendering requires an absolute SEMIOTIC_STATIC_BINARY path on the MCP server"
    }
  if (args.props !== undefined || args.contract !== undefined)
    return {
      svg: null,
      error: "Supply a nativeSource without props and contract"
    }
  const expected =
    args.component === "LineChart"
      ? "line"
      : args.component === "BarChart"
        ? "bar"
        : undefined
  const source = args.nativeSource as Record<string, unknown> | null
  if (!expected || source?.chart !== expected)
    return {
      svg: null,
      error: "nativeSource.chart must match LineChart (line) or BarChart (bar)"
    }
  if (args.nativeView !== undefined && args.nativeAnswer === undefined)
    return { svg: null, error: "nativeView requires nativeAnswer" }
  if (!renderer) {
    renderer = createBoundedRenderer({
      nativeBinary: binary,
      timeoutMs,
      maxOutputBytes,
      maxConcurrent
    })
    process.once("exit", renderer.close)
  }
  const deadline = performance.now() + timeoutMs
  const budget = AbortSignal.timeout(timeoutMs)
  const renderSignal = AbortSignal.any([signal, budget])
  function checkDeadline() {
    if (signal.aborted) throw new BoundedRenderError("CANCELLED", "Native render cancelled")
    if (performance.now() >= deadline || budget.aborted)
      throw new BoundedRenderError("DEADLINE", "Native render deadline exceeded")
  }
  try {
    const original = await renderer.native(JSON.stringify(source), renderSignal)
    checkDeadline()
    if (args.nativeAnswer === undefined) {
      return { ...original, error: null }
    }
    const answer = answerChart(original.semanticScene as unknown as AnswerScene, args.nativeAnswer as ChartAnswerRequest)
    checkDeadline()
    if (args.nativeView === "answer-chart") {
      if (!answer.chart) return { svg: null, error: null, chartAnswer: answer, view: "text" }
      const visual = await renderer.native(JSON.stringify(answer.chart), renderSignal)
      checkDeadline()
      return { ...visual, chartAnswer: answer, view: "answer-chart", error: null }
    }
    return { ...original, chartAnswer: answer, view: "source", error: null }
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
