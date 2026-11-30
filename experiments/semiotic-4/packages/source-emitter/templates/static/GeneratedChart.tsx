import { StaticChart } from "@semiotic-experiment/scatter-react/static"
import type { StaticFrame, StaticRequest } from "@semiotic-experiment/static-host"
import input from "./request.json"
import frame from "./fallback.json"

export function GeneratedChart({ request, fallback }: { request?: StaticRequest, fallback?: StaticFrame }) {
  return <StaticChart request={request ?? input as StaticRequest}
    fallback={fallback ?? (request ? undefined : frame as unknown as StaticFrame)} />
}
