/**
 * Shared transition utilities for PipelineStores.
 *
 * Extracts common easing logic and types used by PipelineStore,
 * OrdinalPipelineStore, NetworkPipelineStore, and GeoPipelineStore.
 */
import type { Style } from "./types"

export type TransitionOpacity = Pick<Style, "opacity" | "fillOpacity" | "strokeOpacity">

/** Copy channels independently of the animated multiplier, including for exits. */
export function snapshotOpacity(style?: TransitionOpacity | null): TransitionOpacity {
  return {
    opacity: style?.opacity ?? 1,
    fillOpacity: style?.fillOpacity,
    strokeOpacity: style?.strokeOpacity
  }
}

// ── Types ──────────────────────────────────────────────────────────────

/** Active transition state tracked by each PipelineStore */
export interface ActiveTransition {
  startTime: number
  duration: number
  /** Intro only: share of the duration over which mark starts are spread. */
  stagger?: number
  /** Set while the running transition is an intro. */
  intro?: true
}

/** Easing mode — determines interpolation curve */
export type EasingMode = "linear" | "ease-out-cubic" | "ease-out"

// ── Easing ─────────────────────────────────────────────────────────────

/**
 * Compute the eased interpolation parameter from raw progress.
 *
 * @param rawT   - Raw linear progress in [0, 1]
 * @param easing - Easing mode. "linear" returns rawT unchanged;
 *                 "ease-out-cubic" (default) applies 1 - (1 - t)^3.
 * @returns Eased progress in [0, 1]
 */
export function computeEasing(rawT: number, easing?: EasingMode): number {
  if (easing === "linear") return rawT
  // Ease-out cubic
  return 1 - Math.pow(1 - rawT, 3)
}

// ── Progress ───────────────────────────────────────────────────────────

/**
 * Compute the raw linear progress of a transition.
 *
 * @param now        - Current timestamp (e.g. performance.now())
 * @param transition - The active transition state
 * @returns Raw progress clamped to [0, 1]
 */
export function computeRawProgress(now: number, transition: ActiveTransition): number {
  // A delayed intro starts in the future; hold at 0 until then.
  const elapsed = Math.max(0, now - transition.startTime)
  return transition.duration <= 0 ? Number(now >= transition.startTime) : Math.min(elapsed / transition.duration, 1)
}

// ── Interpolation helpers ──────────────────────────────────────────────

/**
 * Linearly interpolate between two values.
 *
 * @param from - Start value
 * @param to   - End value
 * @param t    - Eased progress in [0, 1]
 */
export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

/**
 * Get the current timestamp in a way that works both in browser and Node.
 */
export function now(): number {
  return globalThis.performance?.now() ?? Date.now()
}

// ── Animate prop resolution ───────────────────────────────────────────

/**
 * How marks enter when a chart first draws.
 * - `"auto"`: each mark type's natural intro. Bars grow from the baseline,
 *   points scale up, lines and areas are revealed left to right, wedges sweep
 *   open; anything else fades in.
 * - `"grow"`: bar-like marks grow from their base; Sankey bands thicken in place.
 * - `"scale"`: marks scale up about their own center while fading in.
 * - `"fade"`: marks fade in where they are.
 * - `"reveal"`: the whole plot is wiped in from the left. Ignores `stagger`.
 *
 * A mark that cannot perform the kind falls back to its `"auto"` intro.
 */
export type IntroKind = "auto" | "grow" | "scale" | "fade" | "reveal"

/** What a staggered intro follows: horizontal position, vertical position, or draw order. */
export type IntroOrder = "x" | "y" | "index"

export interface IntroConfig {
  /** @default "auto" */
  kind?: IntroKind
  /**
   * Share of the intro, 0 to 0.9, over which mark starts are spread in
   * `order`. With `0.3`, the last mark starts 30% of the way in and every mark
   * takes the remaining 70%. @default 0
   */
  stagger?: number
  /** Defaults to the chart's reading order: `"x"`, `"y"` for horizontal bars, `"index"` for radial and network charts. */
  order?: IntroOrder
  /** Intro duration in ms. Defaults to `animate.duration`. */
  duration?: number
  /** Milliseconds to wait before the intro starts. @default 0 */
  delay?: number
  /** A changed value replays the intro. */
  replayKey?: string | number
}

/** An intro with defaults applied. Flat and primitive, so it compares by value. */
export interface ResolvedIntro {
  kind: IntroKind
  stagger: number
  order?: IntroOrder
  duration?: number
  delay: number
  replayKey?: string | number
}

/** The animate prop type accepted by all HOCs and Stream Frames.
 *  Single source of truth — re-exported by types.ts, ordinalTypes.ts, networkTypes.ts, geoTypes.ts. */
export type AnimateProp =
  | boolean
  | {
      duration?: number
      easing?: "linear" | "ease-out"
      /** `false` skips the intro; a kind or a config chooses how marks enter. */
      intro?: boolean | IntroKind | IntroConfig
    }

const INTRO_KINDS: readonly IntroKind[] = ["auto", "grow", "scale", "fade", "reveal"]
const MAX_STAGGER = 0.9

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

function resolveIntro(intro: boolean | IntroKind | IntroConfig | undefined): ResolvedIntro {
  const config: IntroConfig =
    typeof intro === "string" ? { kind: intro } : typeof intro === "object" && intro ? intro : {}
  const kind = INTRO_KINDS.includes(config.kind as IntroKind) ? (config.kind as IntroKind) : "auto"
  if (process.env.NODE_ENV !== "production" && config.kind != null && kind !== config.kind) {
    console.warn(`[Semiotic] Unknown intro kind "${String(config.kind)}"; using "auto".`)
  }
  const order = config.order === "x" || config.order === "y" || config.order === "index"
    ? config.order
    : undefined
  return {
    kind,
    stagger: finite(config.stagger) ? Math.min(MAX_STAGGER, Math.max(0, config.stagger)) : 0,
    order,
    duration: finite(config.duration) && config.duration >= 0 ? config.duration : undefined,
    delay: finite(config.delay) && config.delay > 0 ? config.delay : 0,
    replayKey: typeof config.replayKey === "string" || finite(config.replayKey) ? config.replayKey : undefined
  }
}

/**
 * Resolve the declarative `animate` prop into a concrete TransitionConfig.
 * Used by all 4 Stream Frames. `animate` takes precedence over `transitionProp`,
 * but inherits its duration and easing when the animate object omits them, so
 * a chart can pair `transition` with `animate={{ intro }}`.
 */
export function resolveAnimateConfig(
  animate: AnimateProp | undefined,
  transitionProp: { duration?: number; easing?: "ease-out" | "linear" } | undefined
): {
  transition: { duration?: number; easing?: "ease-out" | "linear" } | undefined
  introEnabled: boolean
  /** The intro to run, or `null` when there is none. */
  intro: ResolvedIntro | null
} {
  // animate={false} explicitly disables transitions, overriding transitionProp.
  const transition = animate === false ? undefined : animate
    ? animate === true
      ? { duration: 300 }
      : {
          duration: animate.duration ?? transitionProp?.duration ?? 300,
          easing: (animate.easing ?? transitionProp?.easing) === "linear"
            ? ("linear" as const)
            : ("ease-out" as const)
        }
    : transitionProp

  // Skip intro under reduced motion: otherwise computeScene can create it
  // after the frame's fast-forward step and briefly paint the zero state.
  const introEnabled = !!animate &&
    !globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
    (animate === true || animate.intro !== false)

  const intro = introEnabled
    ? resolveIntro(animate === true ? undefined : (animate as { intro?: boolean | IntroKind | IntroConfig }).intro)
    : null
  return { transition, introEnabled, intro }
}

/** The intro a bare `animate` (or a store configured with `true`) runs. */
export const DEFAULT_INTRO: ResolvedIntro = { kind: "auto", stagger: 0, delay: 0 }

/** The replay key of a store's `introAnimation` setting. */
export function introReplayKey(setting: boolean | ResolvedIntro | undefined): string | number | undefined {
  return typeof setting === "object" && setting ? setting.replayKey : undefined
}

/** A value that changes exactly when the resolved intro does, for memo keys. */
export function introSignature(intro: ResolvedIntro | null): string {
  return intro
    ? `${intro.kind}|${intro.stagger}|${intro.order ?? ""}|${intro.duration ?? ""}|${intro.delay}|${intro.replayKey ?? ""}`
    : ""
}
