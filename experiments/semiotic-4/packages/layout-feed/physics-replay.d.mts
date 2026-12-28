import type { PlotView, SettledSpecs } from "./settled-view.mjs"

/** Replay one recorded combine with 1–6 positive lots and up to 64 units. */
export function crucibleView(input: { spec: SettledSpecs["CrucibleChart"] }): PlotView & { stages: string[] }
/** Seeded turns from galton-sample, with one fewer row than bins. */
export function galtonView(input: {
  bins: number
  pegRows: number
  balls: { id: string; turns: boolean[]; bin: number }[]
}): PlotView
