import { StaticChart } from "@semiotic-experiment/scatter-react/static"
import type { MountedChart } from "@semiotic-experiment/static-host"
import type { StaticFrame, ChartRequest } from "@semiotic-experiment/static-host"
import input from "./request.json"
import frame from "./fallback.json"

export function GeneratedChart({ request, fallback, onChartChange }: { request?: ChartRequest, fallback?: StaticFrame, onChartChange?: (chart: MountedChart | null) => void }) {
  return <StaticChart onChartChange={onChartChange} request={request ?? input as ChartRequest}
    fallback={fallback ?? (request ? undefined : frame as unknown as StaticFrame)} />
}
