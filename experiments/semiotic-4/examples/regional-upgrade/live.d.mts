import type { ChartRequest, MountedChart } from "@semiotic/static-host"
import type { ScatterplotProps } from "@semiotic/react/scatter"
import type reports from "./reports.json"

type Snapshot = typeof reports[number]
export type Report = { daily: ChartRequest, regional: ChartRequest, posted: Required<Pick<ScatterplotProps, "request" | "data">> }
export type Owners = {
  daily: MountedChart
  regional: MountedChart
  posted: NonNullable<Parameters<NonNullable<ScatterplotProps["onChartChange"]>>[0]>
}

export function reportFailure(error: unknown): string
export function loadReport(snapshot: Snapshot, corrected: boolean, signal: AbortSignal): Promise<Report>
export function linkReport(owners: Owners, snapshot: Snapshot, onError: (error: unknown) => void): Promise<() => void>
