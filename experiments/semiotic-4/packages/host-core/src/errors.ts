/** What an engine or a host says when it refuses: a stable code first. */
export interface HostDiagnostic { error: string }

/**
 * The one failure type every host throws. `code` is the stable string a
 * caller branches on and `diagnostic` is the complete record behind it.
 * `ScatterError`, `ThemeError` and `ArtifactError` extend it and keep their
 * own names and fields. `code` is the diagnostic's `error`, except on a
 * `ThemeError`, where it is the narrower reason the theme was refused.
 */
export class HostError<D extends HostDiagnostic = HostDiagnostic> extends Error {
  readonly code: string
  readonly diagnostic: D
  constructor(diagnostic: D, message: string = diagnostic.error) {
    super(message)
    this.name = "HostError"
    this.code = diagnostic.error
    this.diagnostic = diagnostic
  }
}

/** A message for a status region: the error's own words, never `[object Object]`. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
