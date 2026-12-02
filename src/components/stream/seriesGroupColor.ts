import type { Style } from "./types"

/** Split and unsplit marks inherit their group's color the same way. */
export function withSeriesGroupColor(
  style: Style,
  group: string,
  resolveGroupColor: (group: string) => string | null,
  line: boolean
): Style {
  if (!style || !group || (line ? style.stroke : style.fill)) return style
  const color = resolveGroupColor(group)
  if (!color) return style
  return line ? { ...style, stroke: color } : { ...style, fill: color, stroke: style.stroke || color }
}
