export interface ChartFields {
  renderer?: "canvas" | "svg"
  request?: unknown
  data?: unknown
  source?: unknown
  /** The drawing module of a histogram, heatmap or waterfall, served beside `source`. */
  viewSource?: unknown
  animation?: unknown
  animationSource?: unknown
}
export type MountInputs<Request extends {data?: unknown}, Options> =
  { request?: Request; data?: Request["data"] } & Pick<Options, Extract<keyof Options, "source" | "animation" | "animationSource" | "renderer">>

export type ChartAttachment<I extends ChartFields, H> = (
  element: HTMLElement, inputs: I, changed: (chart: H | null) => void, failed: (error: unknown) => void,
) => () => void
