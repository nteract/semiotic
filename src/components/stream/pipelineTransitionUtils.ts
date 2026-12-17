/**
 * Shared transition utilities for PipelineStores.
 *
 * Extracts common easing logic and types used by PipelineStore,
 * OrdinalPipelineStore, NetworkPipelineStore, and GeoPipelineStore.
 */
import type { Style } from "./types"
import type { TravelDuration } from "./travelDuration"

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
  /** Shared eased progress of an update, also used by its axes. */
  progress?: number
  startTime: number
  duration: number
  /** Intro only: marks carry their own start and span, so each has its own progress. */
  staged?: true
  /** Set while the running transition is an intro. */
  intro?: true
}

/** Maps raw progress, 0 to 1, onto eased progress. */
export type EasingFunction = (t: number) => number

/**
 * How progress is eased: a named curve or a function of raw progress.
 * `"ease-out"` is an ease-out cubic; `cubicBezier(x1, y1, x2, y2)` builds the
 * function of a CSS `cubic-bezier()` curve.
 */
export type Easing = "linear" | "ease-out" | EasingFunction

/** An easing as the engines receive it. `"ease-out-cubic"` is `"ease-out"`. */
export type EasingMode = Easing | "ease-out-cubic"

// ── Easing ─────────────────────────────────────────────────────────────

/**
 * Compute the eased interpolation parameter from raw progress.
 *
 * @param rawT   - Raw linear progress in [0, 1]
 * @param easing - "linear" returns rawT unchanged; a function is applied;
 *                 anything else is an ease-out cubic, 1 - (1 - t)^3.
 * @returns Eased progress
 */
export function computeEasing(rawT: number, easing?: EasingMode): number {
  if (easing === "linear") return rawT
  if (typeof easing === "function") return easing(rawT)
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

/** One mark of the first scene, as an intro schedule sees it. */
export interface IntroMark {
  /** The scene node type: `"point"`, `"rect"`, `"line"`, `"area"`, `"wedge"` and so on. */
  type: string
  /** The mark's place along `order`, 0 (first) to 1 (last). Marks at one position share a value. */
  u: number
  /** Position among the scheduled marks, in draw order. */
  index: number
  /** The mark's settled center in plot pixels. A line or area reports its first vertex. */
  x: number
  y: number
  /** The series or stack the mark belongs to, when it has one. */
  group?: string
  /** The datum behind the mark, when the mark stands for a single one. */
  datum?: unknown
}

/** When one mark makes its move, in milliseconds from the start of the intro. */
export interface IntroTiming {
  /** Milliseconds before the mark starts. */
  delay: number
  /** Milliseconds the mark's move takes. `0` lands it at once. */
  duration: number
  /** The mark's own easing. Defaults to the chart's. */
  easing?: Easing
}

/** What an intro schedule knows about the chart. */
export interface IntroScheduleContext {
  /** The intro's configured duration in ms: `intro.duration`, else `animate.duration`. */
  duration: number
  /** What `u` follows. */
  order: IntroOrder
  /** Plot size in pixels. */
  width: number
  height: number
}

/**
 * Times every mark of an intro. Returns one timing per mark, in the order
 * given; a mark with no timing runs for the whole intro. The intro lasts
 * until the last mark lands, whatever `duration` says.
 */
export type IntroSchedule = (
  marks: readonly IntroMark[],
  context: IntroScheduleContext
) => readonly (IntroTiming | null | undefined)[]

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
  /**
   * Times each mark itself, in place of `stagger`: every mark gets its own
   * delay, duration and easing. `frontSchedule` builds one that follows an
   * eased front across the plot. Ignored by `"reveal"`, which moves no mark.
   * A function, so not part of a serialized config.
   */
  schedule?: IntroSchedule
}

/** An intro with defaults applied. Flat: every field but `schedule` compares by value. */
export interface ResolvedIntro {
  kind: IntroKind
  stagger: number
  order?: IntroOrder
  duration?: number
  delay: number
  replayKey?: string | number
  schedule?: IntroSchedule
}

/** The animate prop type accepted by all HOCs and Stream Frames.
 *  Single source of truth — re-exported by types.ts, ordinalTypes.ts, networkTypes.ts, geoTypes.ts. */
export type AnimateProp =
  | boolean
  | {
      duration?: number
      /** `"ease-out"` (default), `"linear"`, or a function of progress such as `cubicBezier(0.2, 0, 0, 1)`. */
      easing?: Easing
      /**
       * Duration from travel, in place of `duration`: steps
       * (`[{ upTo: 80, duration: 150 }, { duration: 300 }]`) or a function of
       * pixels. Farther-moving transitions take longer. XY and ordinal charts.
       */
      travelDuration?: TravelDuration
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
    replayKey: typeof config.replayKey === "string" || finite(config.replayKey) ? config.replayKey : undefined,
    schedule: config.schedule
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
  transitionProp: { duration?: number; easing?: Easing; travelDuration?: TravelDuration } | undefined
): {
  transition: { duration?: number; easing?: Easing; travelDuration?: TravelDuration } | undefined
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
          // Passed on as given: `computeEasing` eases out for anything it does not know.
          easing: animate.easing ?? transitionProp?.easing ?? "ease-out",
          travelDuration: animate.travelDuration ?? transitionProp?.travelDuration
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

/** A value that changes exactly when the resolved intro's value fields do, for memo keys. `schedule` compares by identity. */
export function introSignature(intro: ResolvedIntro | null): string {
  return intro
    ? `${intro.kind}|${intro.stagger}|${intro.order ?? ""}|${intro.duration ?? ""}|${intro.delay}|${intro.replayKey ?? ""}`
    : ""
}
