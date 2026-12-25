export interface PlaceholderOptions {
  /** What the chart is called. It is shown and read out with each state. */
  title: string
  /** The room to hold for the chart, in pixels. It narrows with its container and keeps its shape. The default is 600 by 400. */
  size?: { width: number; height: number }
  /** What to say first. The default is loading. */
  state?: "loading" | "empty" | "hidden"
  /** The words for each state, for another language or another tone. */
  words?: { loading?: string; empty?: string; failed?: string }
}
export interface ChartPlaceholder {
  readonly state: "loading" | "empty" | "error" | "hidden"
  /** Say the chart is on its way. */
  loading(words?: string): void
  /** Say there is nothing to show, in these words or the usual ones. */
  empty(words?: string): void
  /** Say the chart could not be shown, with the error's message or a reason of your own beneath. */
  failed(error: unknown): void
  /** Make way for the chart. The placeholder stays in the container, unseen. */
  hide(): void
  /**
   * Say loading until the work settles. A result makes way for the chart, null
   * leaves the empty statement, and a failure is shown and thrown on. Work that
   * returns nothing is taken to have mounted its chart.
   */
  until<T>(work: PromiseLike<T> | (() => T | PromiseLike<T>)): Promise<T>
  /** Remove the placeholder. A statement made afterward is ignored, so an event that arrives late does no harm. */
  dispose(): void
}
/** Holds a chart's room in its container and says whether the chart is loading, empty or failed. */
export function chartPlaceholder(container: HTMLElement, options: PlaceholderOptions): ChartPlaceholder
