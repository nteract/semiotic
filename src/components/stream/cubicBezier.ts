import type { EasingFunction } from "./pipelineTransitionUtils"

/**
 * The easing function of a CSS `cubic-bezier(x1, y1, x2, y2)` curve, for
 * `animate.easing` and the easings of an intro schedule.
 *
 * `x1` and `x2` are clamped to 0–1, as CSS requires, so the curve has one
 * value per progress.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  const clamp = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value)
  const cx = 3 * clamp(x1)
  const bx = 3 * (clamp(x2) - clamp(x1)) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  return (t) => {
    if (!(t > 0)) return 0
    if (t >= 1) return 1
    // x(s) rises with s, so bisection finds the s whose x is t.
    let low = 0
    let high = 1
    let s = t
    for (let i = 0; i < 30; i++) {
      const x = ((ax * s + bx) * s + cx) * s
      if (Math.abs(x - t) < 1e-7) break
      if (x < t) low = s
      else high = s
      s = (low + high) / 2
    }
    return ((ay * s + by) * s + cy) * s
  }
}
