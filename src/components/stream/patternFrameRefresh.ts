import { FILL_PATTERN_MOTION_STEP_MS } from "./fillPattern/runtime"

/**
 * What a frame remembers about fill patterns that move (`motion`, the
 * `"pulse"` preset): whether its last data paint drew one, and when.
 */
export interface PatternMotionFrame {
  animating: boolean
  paintedAt: number
}

export const idlePatternMotion = (): PatternMotionFrame => ({ animating: false, paintedAt: 0 })

/**
 * Is the data canvas due a repaint for its moving patterns? They step at a
 * fixed rate, so frames in between leave the canvas alone.
 */
export function patternFrameDue(frame: PatternMotionFrame, now: number): boolean {
  return frame.animating && now - frame.paintedAt >= FILL_PATTERN_MOTION_STEP_MS
}

/**
 * Record a data paint: `animating` is what `paintSceneWithBackend` returned.
 * A frame keeps scheduling while this is `true`, and stops when the pattern
 * leaves the scene, the chart pauses, or motion is reduced.
 */
export function notePatternPaint(frame: PatternMotionFrame, now: number, animating: boolean): boolean {
  frame.animating = animating
  frame.paintedAt = now
  return animating
}
