import { StaticChart } from "@semiotic-experiment/scatter-react/static"
import type { MountedChart } from "@semiotic-experiment/static-host"
import type { StaticFrame, ChartRequest } from "@semiotic-experiment/static-host"
import type { AnimationSpec } from "@semiotic-experiment/static-host"
import motion from "./animation.json"
import input from "./request.json"
import frame from "./fallback.json"

export function GeneratedChart({ request, fallback, animation, renderer, onChartChange }: { renderer?: "canvas" | "svg", animation?: AnimationSpec, request?: ChartRequest, fallback?: StaticFrame, onChartChange?: (chart: MountedChart | null) => void }) {
  return <StaticChart renderer={renderer} animation={animation ?? request?.animation ?? motion as AnimationSpec} onChartChange={onChartChange} request={request ?? input as ChartRequest}
    fallback={fallback ?? (request ? undefined : frame as unknown as StaticFrame)} />
}
