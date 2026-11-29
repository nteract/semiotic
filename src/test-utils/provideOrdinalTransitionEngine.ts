import { ordinalTransitions } from "../components/stream/ordinalTransitionEngine"
import { ordinalTransitionEngine } from "../components/stream/ordinalTransitions"

// The ordinal transition engine loads on demand in the browser; tests that
// exercise transitions or intros synchronously install it up front.
ordinalTransitions.provide(ordinalTransitionEngine)
