/** A plot-space clip rectangle carried by a scene node. */
export interface SceneClipRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Does this clip own the x position? Half-open — `[x, x + width)` — so two
 * clips that share an edge never both claim it, and a series split into
 * abutting parts reports each position exactly once.
 */
export function clipOwnsX(clip: SceneClipRect | undefined, x: number): boolean {
  return !clip || (x >= clip.x && x < clip.x + clip.width)
}
