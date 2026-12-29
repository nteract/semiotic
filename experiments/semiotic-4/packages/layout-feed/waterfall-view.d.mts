import type { CurrencyUnit, TimeUnit, CountViewOptions, RectFurniture, RectHandle, RectIntent, RectLook, TitleRequest } from "./count-view.mjs"
import type { IntentReceipt } from "@semiotic-experiment/host-core/core/intent.js"
import type { AnimationSpec, AnimationController } from "./index.mjs"
import type { TimeScene } from "./time.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"

export interface WaterfallRow { id?: string; step?: string | number; time?: number | Date; value?: number | null; category?: string; [field: string]: unknown }
export interface WaterfallRequest extends RectLook, RectIntent, RectFurniture {
  x?: "time" | "step"
  /** Time when x is "time", and currency shared by changes and balances. */
  units?: { x?: TimeUnit; value?: CurrencyUnit }
  /** Declare the stable source ID for each change to link it automatically. */
  idField?: string
  xField?: string
  valueField?: string
  capacity?: number
  data?: WaterfallRow[]
  plot?: {width: number; height: number}
  title?: TitleRequest
  description?: string
  initialValue?: number
  positiveColor?: string
  negativeColor?: string
  /** Join each step to the next with a line. `update({ connectors })` changes it in place. */
  connectors?: boolean
  gap?: number
  animation?: AnimationSpec
}
export function mountWaterfall(container: HTMLElement, request?: WaterfallRequest, options?: Omit<CountViewOptions, "plot" | "title" | "description">): Promise<RectHandle<{ connectors: boolean }> & {
  readonly animation?: AnimationController
  readonly presentationError: unknown
  contributorFrame?(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  /** Present when the request stated an intent. A waterfall has no setting an aim chooses. */
  readonly intent?: IntentReceipt
  push(rows: WaterfallRow | WaterfallRow[]): TimeScene
  /** Replace every retained reading. Resolves with the new scene once its owner is ready. */
  reset(rows?: WaterfallRow[]): Promise<TimeScene>
  snapshot(): TimeScene
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
