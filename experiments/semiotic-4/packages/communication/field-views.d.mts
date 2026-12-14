import type { NetworkSuggestionResponse, PointSuggestionResponse, SuggestionResponse } from "./interop.mjs"

/** Validate untrusted row/field bindings before any native projection. */
export function suggestFields(options: unknown): SuggestionResponse | PointSuggestionResponse | NetworkSuggestionResponse
