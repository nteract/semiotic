import type * as React from "react"
import type { DataState } from "../charts/shared/dataState"
import type { ControlObservationCallback } from "./controlContract"

export type SentenceFilterPrimitive = string | number | boolean | null

export type SentenceFilterValue =
  | SentenceFilterPrimitive
  | string[]
  | number[]
  | [number, number]

export interface SentenceFilterOption<T = SentenceFilterPrimitive> {
  value: T
  label: React.ReactNode
  description?: React.ReactNode
  count?: number
  disabled?: boolean
  keywords?: string[]
}

/**
 * How a sentence value is drawn.
 *
 * - `"underline"`: accent-colored text with an underline. Reads as prose.
 * - `"pill"`: a rounded, tinted chip in the sentence's own text color. An
 *   editable pill carries a small caret.
 */
export type SentenceFilterAppearance = "underline" | "pill"

export interface SentenceFilterBaseDefinition<T = SentenceFilterValue> {
  label: string
  description?: string
  disabled?: boolean
  allowClear?: boolean
  emptyLabel?: React.ReactNode
  accent?: string
  /** Draws this value as an underline or a pill, overriding the sentence's `appearance`. */
  appearance?: SentenceFilterAppearance
  /**
   * Whether the value is settled (`"settled"`, the default), still arriving
   * (`"pending"`), or estimated (`"projected"`). A pill takes a tint of
   * `accent` for `"pending"`, and a lighter tint with a dashed outline in
   * `accent` for `"projected"`; the `--semiotic-data-state-*` CSS variables
   * restyle either. An underlined value draws a dashed underline for
   * `"projected"` and is unchanged for `"pending"`.
   */
  dataState?: DataState
  formatValue?: (
    value: T,
    filters: Record<string, SentenceFilterValue>,
  ) => React.ReactNode
  getAccessibleValue?: (
    value: T,
    filters: Record<string, SentenceFilterValue>,
  ) => string
}

export interface SentenceFilterSelectDefinition
  extends SentenceFilterBaseDefinition {
  type: "select"
  options: SentenceFilterOption[]
  searchable?: boolean
}

export interface SentenceFilterMultiSelectDefinition
  extends SentenceFilterBaseDefinition {
  type: "multiselect"
  options: SentenceFilterOption[]
  searchable?: boolean
  conjunction?: "and" | "or"
}

export interface SentenceFilterNumberDefinition
  extends SentenceFilterBaseDefinition<number> {
  type: "number"
  min?: number
  max?: number
  step?: number
  inputMode?: "input" | "slider" | "both"
}

export interface SentenceFilterRangeDefinition
  extends SentenceFilterBaseDefinition<[number, number]> {
  type: "range"
  min: number
  max: number
  step?: number
}

export interface SentenceFilterToggleDefinition
  extends SentenceFilterBaseDefinition<boolean> {
  type: "toggle"
  trueLabel?: React.ReactNode
  falseLabel?: React.ReactNode
}

export interface SentenceFilterTextDefinition
  extends SentenceFilterBaseDefinition<string> {
  type: "text"
  suggestions?: SentenceFilterOption<string>[]
  placeholder?: string
}

/**
 * A computed, read-only value shown in the sentence: a total, a projection.
 * The value is read from `filters[key]` and formatted through `formatValue`
 * and `getAccessibleValue` like any other definition. It never opens an
 * editor, never calls `onChange`, and emits no observation. `readOnly` has
 * no effect on it; `disabled` dims it and turns off `onActivate`.
 *
 * In the underline appearance a value without `onActivate` has no underline,
 * because an underline marks something the reader can act on. A projection
 * keeps its dashed underline.
 */
export interface SentenceFilterValueDefinition
  extends SentenceFilterBaseDefinition {
  type: "value"
  /** Called when the reader activates the value (click, Enter, Space). Without it the value is plain text in a pill, not a button. */
  onActivate?: () => void
  /** Describes what activating does, appended to the accessible name (e.g. "Pin on the chart"). */
  activateLabel?: string
}

export type SentenceFilterDefinition =
  | SentenceFilterSelectDefinition
  | SentenceFilterMultiSelectDefinition
  | SentenceFilterNumberDefinition
  | SentenceFilterRangeDefinition
  | SentenceFilterToggleDefinition
  | SentenceFilterTextDefinition
  | SentenceFilterValueDefinition

export interface SentenceFilterChangeMeta {
  key: string
  previousValue: SentenceFilterValue
  value: SentenceFilterValue
  source: "pointer" | "keyboard" | "input" | "clear" | "programmatic"
}

export interface SentenceFilterRenderContext {
  key: string
  value: SentenceFilterValue
  filters: Record<string, SentenceFilterValue>
  /** The definition being edited. A computed `"value"` has no editor, so it never arrives here. */
  definition: Exclude<SentenceFilterDefinition, SentenceFilterValueDefinition>
  setValue: (
    value: SentenceFilterValue,
    source?: SentenceFilterChangeMeta["source"],
  ) => void
  close: () => void
}

export interface SentenceFilterProps {
  sentence: string
  /** Controlled filter values. */
  filters?: Record<string, SentenceFilterValue>
  /** Initial values for the optional uncontrolled form. */
  defaultFilters?: Record<string, SentenceFilterValue>
  definitions: Record<string, SentenceFilterDefinition>
  onChange?: (
    filters: Record<string, SentenceFilterValue>,
    meta: SentenceFilterChangeMeta,
  ) => void
  as?: React.ElementType
  className?: string
  style?: React.CSSProperties
  size?: "small" | "medium" | "large" | "inherit"
  /**
   * How values are drawn: underlined text or pills. A definition's own
   * `appearance` overrides it. @default "underline"
   */
  appearance?: SentenceFilterAppearance
  align?: "start" | "center" | "end"
  wrap?: boolean
  disabled?: boolean
  readOnly?: boolean
  ariaLabel?: string
  id?: string
  renderControl?: (context: SentenceFilterRenderContext) => React.ReactNode
  onOpenChange?: (key: string | null) => void
  /**
   * Receives `semiotic/controls` observations for `number` and `range`
   * filters: `control-start`, `control-change`, and `control-end` for each
   * committed value, with `controlType` `"value"` (number) or
   * `"range-boundary"` (range) and `controlId` set to the filter key. Other
   * filter types have no numeric value and emit none.
   */
  onObservation?: ControlObservationCallback
  /** Chart the filters drive, carried on observations. */
  chartId?: string
  /** Observation `chartType`. @default "SentenceFilter" */
  chartType?: string
}

