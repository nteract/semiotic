import * as React from "react"
import type { SentenceFilterAppearance, SentenceFilterValueDefinition } from "./sentenceFilterTypes"
import { valueSurfaceStyle, visuallyHiddenStyle } from "./sentenceFilterStyles"

/**
 * A computed, read-only sentence value. With `onActivate` it is a button the
 * reader can press; without it, text. It has no editor and never changes a
 * filter.
 */
export function ComputedValue({
  filterKey, definition, appearance, accent, shown, spoken, disabled,
}: {
  filterKey: string
  definition: SentenceFilterValueDefinition
  appearance: SentenceFilterAppearance
  accent: string
  shown: React.ReactNode
  spoken: string
  disabled: boolean
}) {
  const [hovered, setHovered] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const { onActivate, activateLabel, dataState } = definition
  // Both elements are keyed by appearance, so a change remounts them: the two
  // looks set different font and border properties, which React cannot swap
  // in place on one element.
  const shared = {
    "data-sentence-filter-key": filterKey,
    "data-sentence-filter-type": "value",
    "data-sentence-filter-appearance": appearance === "pill" ? appearance : undefined,
    "data-sentence-filter-data-state": dataState,
    style: valueSurfaceStyle({
      appearance,
      dataState,
      accent,
      interactive: Boolean(onActivate),
      active: hovered,
      focused,
      unavailable: disabled,
    }),
  }
  if (!onActivate) {
    return (
      <span key={appearance} {...shared}>
        {/* The spoken form replaces the visible one only when the author wrote it. */}
        {definition.getAccessibleValue ? (
          <>
            <span aria-hidden="true">{shown}</span>
            <span style={visuallyHiddenStyle}>{spoken}</span>
          </>
        ) : shown}
      </span>
    )
  }
  return (
    <button
      key={appearance}
      {...shared}
      type="button"
      aria-label={activateLabel ? `${definition.label}: ${spoken}. ${activateLabel}` : `${definition.label}: ${spoken}`}
      disabled={disabled}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={() => {
        if (!disabled) onActivate()
      }}
    >
      {shown}
    </button>
  )
}
