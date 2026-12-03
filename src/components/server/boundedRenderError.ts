export type BoundedRenderErrorCode =
  | "INVALID_REQUEST"
  | "INPUT_LIMIT"
  | "BUSY"
  | "DEADLINE"
  | "CANCELLED"
  | "WORK_LIMIT"
  | "MARK_LIMIT"
  | "OUTPUT_LIMIT"
  | "RENDER_FAILED"

export class BoundedRenderError extends Error {
  constructor(
    public readonly code: BoundedRenderErrorCode,
    message: string
  ) {
    super(message)
    this.name = "BoundedRenderError"
  }
}
