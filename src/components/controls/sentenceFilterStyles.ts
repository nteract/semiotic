import type * as React from "react"
import type { DataState } from "../charts/shared/dataState"
import { dataStateTintStyle } from "../charts/shared/dataStateSurface"
import type { SentenceFilterAppearance } from "./sentenceFilterTypes"

export const visuallyHiddenStyle: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
}

export const popoverStyle: React.CSSProperties = {
  position: "absolute",
  zIndex: 30,
  top: "calc(100% + 0.5rem)",
  left: 0,
  boxSizing: "border-box",
  display: "flex",
  flexDirection: "column",
  gap: 8,
  width: "var(--sentence-filter-popover-width, 18rem)",
  maxWidth: "min(22rem, calc(100vw - 2rem))",
  maxHeight: "min(24rem, calc(100vh - 2rem))",
  overflow: "auto",
  padding: 12,
  color: "var(--sentence-filter-text-color, var(--semiotic-text, #1f2933))",
  backgroundColor: "var(--semiotic-bg, #fff)",
  border: "1px solid var(--semiotic-border, #cbd5e1)",
  borderRadius: 6,
  boxShadow: "0 10px 28px rgba(15, 23, 42, 0.18)",
  fontFamily: "inherit",
  fontSize: "1rem",
  fontWeight: 400,
  lineHeight: 1.4,
  textAlign: "left",
  whiteSpace: "normal",
}

export const fieldStyle: React.CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  minHeight: 38,
  padding: "6px 8px",
  color: "inherit",
  backgroundColor: "var(--semiotic-bg, #fff)",
  border: "1px solid var(--semiotic-border, #94a3b8)",
  borderRadius: 4,
  font: "inherit",
}

export const optionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  width: "100%",
  minHeight: 38,
  padding: "7px 8px",
  color: "inherit",
  backgroundColor: "transparent",
  border: 0,
  borderRadius: 4,
  font: "inherit",
  textAlign: "left",
  cursor: "pointer",
}


export const DEFAULT_ACCENT = "var(--sentence-filter-accent, var(--semiotic-primary, #4e79a7))"

const HOVER_BACKGROUND = "var(--sentence-filter-hover-background, rgba(78, 121, 167, 0.12))"
// Tints of the sentence's own text color, so a pill reads on light and dark pages.
const PILL_BACKGROUND = "var(--sentence-filter-pill-background, color-mix(in srgb, currentColor 9%, transparent))"
const PILL_HOVER_BACKGROUND = "var(--sentence-filter-pill-hover-background, color-mix(in srgb, currentColor 16%, transparent))"

export interface ValueSurfaceState {
  appearance: SentenceFilterAppearance
  dataState: DataState | undefined
  accent: string
  /** A button the reader can use. False for a computed value shown as text. */
  interactive: boolean
  /** Hovered, or its editor is open. */
  active: boolean
  focused: boolean
  /** Disabled or read-only: dimmed, with no pointer cursor. */
  unavailable: boolean
}

/** Inline style of one sentence value: an underlined word or a pill. */
export function valueSurfaceStyle({
  appearance, dataState, accent, interactive, active, focused, unavailable,
}: ValueSurfaceState): React.CSSProperties {
  const projected = dataState === "projected"
  const outline = focused
    ? "2px solid var(--sentence-filter-focus-color, currentColor)"
    : "2px solid transparent"
  const cursor = interactive && !unavailable ? "pointer" : "default"
  const opacity = unavailable ? 0.6 : 1
  if (appearance === "pill") {
    return {
      appearance: "none",
      display: "inline-block",
      // A projection's 1px outline takes the place of 1px of padding.
      padding: projected ? "0 9px" : "0 10px",
      margin: "0 1px",
      color: "var(--sentence-filter-pill-color, inherit)",
      ...dataStateTintStyle(dataState, accent, {
        neutral: PILL_BACKGROUND,
        neutralActive: PILL_HOVER_BACKGROUND,
        active,
      }),
      borderRadius: "var(--sentence-filter-pill-radius, 14px)",
      outline,
      outlineOffset: 2,
      font: "inherit",
      fontSize: "0.88em",
      fontWeight: 400,
      lineHeight: 1.55,
      verticalAlign: "1px",
      textAlign: "inherit",
      cursor,
      opacity,
    }
  }
  // An underline marks a value the reader can act on, so a computed value
  // shown as text has none. A projection keeps its dashed underline either way.
  const underline = projected ? "dashed" : interactive ? "solid" : null
  return {
    appearance: "none",
    display: "inline",
    minWidth: 24,
    padding: "0.35em 0.12em",
    margin: "-0.35em 0",
    color: accent,
    backgroundColor: active ? HOVER_BACKGROUND : "transparent",
    border: 0,
    borderBottom: underline
      ? `var(--sentence-filter-underline-thickness, 0.09em) ${underline} currentColor`
      : 0,
    borderRadius: 2,
    outline,
    outlineOffset: 2,
    font: "inherit",
    fontWeight: 600,
    lineHeight: "inherit",
    textAlign: "inherit",
    cursor,
    opacity,
  }
}

/** The mark after an editable pill's value that shows it can be changed. */
export const pillCaretStyle: React.CSSProperties = {
  marginLeft: "0.35em",
  fontSize: "0.8em",
  opacity: 0.6,
}
