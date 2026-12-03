import { isAbsolute } from "node:path"
import {
  BoundedRenderError,
  createBoundedRenderer,
  type BoundedRenderErrorCode
} from "semiotic/server/node"
import type { RenderEvidence } from "semiotic/server"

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
  if (!renderer) {
    renderer = createBoundedRenderer({
      nativeBinary: binary,
      timeoutMs,
      maxOutputBytes,
      maxConcurrent
    })
    process.once("exit", renderer.close)
  }
  try {
    return {
      ...(await renderer.native(JSON.stringify(source), signal)),
      error: null
    }
  } catch (error) {
    const code =
      error instanceof BoundedRenderError ? errorCodes[error.code] : undefined
    return {
      svg: null,
      error: error instanceof Error ? error.message : "Native render failed",
      code
    }
  }
}
