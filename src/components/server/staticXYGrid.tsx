import * as React from "react"
import type { StreamLayout } from "../stream/types"
import type { XYFrameAxisConfig } from "../stream/xyFrameAxisTypes"
import type { SemioticTheme } from "../store/themeCore"
import { XYGrid } from "../stream/XYGrid"
import type { primaryXYTicks } from "../stream/xyAxisTicks"

/** Use the positions already selected for the static axes. */
export function renderGridSVG(
  ticks: ReturnType<typeof primaryXYTicks>, layout: StreamLayout, theme: SemioticTheme,
  idPrefix?: string, axes?: XYFrameAxisConfig[]
): React.ReactNode {
  return <XYGrid id={idPrefix ? `${idPrefix}-grid` : "grid"} className="semiotic-grid"
    opacity={0.8} stroke={theme.colors.grid} strokeWidth={0.5} axes={axes}
    xTicks={ticks.xTicks} yTicks={ticks.yTicks} width={layout.width} height={layout.height} />
}
