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
  /**
   * Why a native renderer stopped, for server logs only. May contain source
   * locations or other private data. Keep it out of replies to clients.
   */
  declare readonly diagnostic?: string

  constructor(
    public readonly code: BoundedRenderErrorCode,
    message: string
  ) {
    super(message)
    this.name = "BoundedRenderError"
  }
}
