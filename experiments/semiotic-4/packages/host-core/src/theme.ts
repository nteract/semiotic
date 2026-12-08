/**
 * Theme and style-rule types for the Semiotic 4 engines, and the few helpers
 * a host needs to use a resolved theme.
 *
 * The engine resolves a theme; nothing here parses a color or merges a mode.
 * A host sends the authored theme with its request and reads the resolved one
 * back from the scene, so every renderer and every framework agrees.
 */

import { HostError } from "./errors.js"

export type PresetName = "semiotic" | "semiotic-dark" | "classic" | "light" | "dark" | "high-contrast"
type Px = number | `${number}px`
type FontWeight = number | "normal" | "bold"
/** A dash pattern as SVG writes it (`"4 2"`) or as a list of lengths. */
type DashPattern = string | number[]

export interface ThemeColors {
  /** `"transparent"` leaves the page showing through. */
  background?: string
  surface?: string
  text?: string
  textSecondary?: string
  /** The color of a single series. */
  primary?: string
  secondary?: string
  border?: string
  grid?: string
  cellBorder?: string
  focus?: string
  annotation?: string
  success?: string
  warning?: string
  danger?: string
  error?: string
  info?: string
  neutral?: string
  categorical?: string[]
  /** Color stops, or a named scheme the consumer resolves. */
  sequential?: string | string[]
  diverging?: string | string[]
}

export interface ThemeTypography {
  fontFamily?: string
  titleFontFamily?: string
  tickFontFamily?: string
  legendFontFamily?: string
  titleSize?: Px
  titleWeight?: FontWeight
  labelSize?: Px
  tickSize?: Px
  legendSize?: Px
  legendWeight?: FontWeight
}

interface StrokeTheme { color?: string; width?: Px; visible?: boolean }

export interface ThemeAxis {
  line?: StrokeTheme
  tick?: StrokeTheme & { length?: Px }
  grid?: StrokeTheme & { dash?: DashPattern }
  baseline?: StrokeTheme
}

export interface ThemeMarks {
  bar?: { bandPadding?: number; maxWidth?: Px; cornerRadius?: Px }
  line?: { width?: Px; pointRadius?: Px }
  point?: { radius?: Px; opacity?: number }
}

/** Parallel stripes. Field names match the Semiotic 3 `HatchFill`. */
export interface HatchTexture {
  type: "hatch"
  background?: string
  stroke?: string
  lineWidth?: number
  spacing?: number
  /** Drawn at the nearest of 0, 45, 90 and 135 degrees. */
  angle?: number
  lineOpacity?: number
}

/** A lattice of whole cells, fitted to the mark and never cut by its edge. */
export interface GridTexture {
  type: "grid"
  cell?: "square" | "dot"
  pitch?: number
  size?: number
  color?: string
  opacity?: number
  background?: string
  backgroundOpacity?: number
}

export type Texture = HatchTexture | GridTexture

/** What a data state changes on one kind of mark. */
export interface DataStateLook {
  /** Empties the interior, leaving the outline. */
  fill?: "none"
  fillOpacity?: number
  strokeOpacity?: number
  /** `"mark"` outlines the mark in its own color. */
  stroke?: string
  strokeWidth?: Px
  strokeDasharray?: DashPattern
  /** Multiplies a point's radius. */
  radius?: number
  pattern?: Texture
}

export type DataStateLooks = Partial<Record<"fill" | "line" | "point", DataStateLook>>

export interface ThemeLayer {
  scheme?: "light" | "dark"
  radius?: Px
  colors?: ThemeColors
  typography?: ThemeTypography
  axis?: ThemeAxis
  legend?: { swatch?: "mark" | "square" | "circle" | "line"; swatchSize?: Px }
  marks?: ThemeMarks
  selection?: { color?: string; opacity?: number; strokeWidth?: Px }
  tooltip?: { background?: string; text?: string; border?: string; radius?: Px; fontSize?: Px; shadow?: string; padding?: string }
  dataStates?: { pending?: DataStateLooks; projected?: DataStateLooks }
  accessibility?: { contrast?: "off" | "report" | "enforce"; colorBlindSafe?: boolean; highContrast?: boolean }
}

/** Token values, by dotted name. A group may nest, and a leaf may be a
 * design-token object with `$value`. Any theme string may be `"{name}"`. */
export interface TokenTree { [name: string]: string | number | TokenTree }

/** The version 1 theme document. It is read strictly: an unknown key is an error. */
export interface ThemeV1 extends ThemeLayer {
  version: 1
  extends?: PresetName
  /** `"light"`, `"dark"`, or the name of an entry in `modes`. */
  mode?: string
  /** `"cascade"` writes `var(--semiotic-…, <resolved>)` so the page can override. */
  paint?: "inline" | "cascade"
  tokens?: TokenTree
  modes?: Record<string, ThemeLayer & { tokens?: TokenTree }>
}

/** A Semiotic 3 theme object. It has no `version` and is read leniently:
 * what the engine cannot honor is dropped and listed in `diagnostics`. */
export interface Semiotic3Theme {
  version?: never
  mode?: "light" | "dark"
  colors?: ThemeColors & { selection?: string; selectionOpacity?: number }
  typography?: ThemeTypography & { titleFontSize?: Px; titleFontWeight?: FontWeight; legendFontWeight?: FontWeight }
  tooltip?: { background?: string; text?: string; borderRadius?: Px; fontSize?: Px; shadow?: string }
  borderRadius?: Px
  [key: string]: unknown
}

export type Theme = PresetName | ThemeV1 | Semiotic3Theme

export interface StyleThreshold {
  /** A resolved channel, whatever the record's field is called. */
  axis?: "x" | "y" | "value"
  /** A record field: `id`, `x`, `y`, `value`, `category` or `index`. */
  field?: string
  gt?: number
  gte?: number
  lt?: number
  lte?: number
  eq?: number | string
  ne?: number | string
  within?: [number, number]
  outside?: [number, number]
  in?: Array<number | string>
}

export interface RuleStyle {
  /** A color, a theme role such as `"var(--semiotic-danger)"`, or a hatch. */
  fill?: string | HatchTexture
  fillOpacity?: number
  fillPattern?: "grid" | "pulse" | "none" | Omit<GridTexture, "type">
  dataState?: "settled" | "pending" | "projected"
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: DashPattern
  opacity?: number
  /** A point's radius in pixels. */
  radius?: number
}

/** Every matching rule applies in order; for one property the last wins. */
export interface StyleRule { when: boolean | StyleThreshold; style: RuleStyle }

export interface ThemeDiagnostic { level: "info" | "warning"; code: string; path: string; detail: string }

interface ResolvedStroke { color: string; width: number; visible: boolean }

/** A theme as the engine resolved it. Colors are six-digit hex and sizes are
 * pixels, whatever the authored theme used. */
export interface ResolvedTheme {
  scheme: "light" | "dark"
  mode: string
  paint: "inline" | "cascade"
  radius: number
  colors: Required<Omit<ThemeColors, "categorical" | "sequential" | "diverging">> & {
    categorical: string[]
    sequential: string | string[]
    diverging: string | string[]
  }
  typography: {
    fontFamily: string; titleFontFamily: string; tickFontFamily: string; legendFontFamily: string
    titleSize: number; titleWeight: number; labelSize: number; tickSize: number; legendSize: number; legendWeight: number
  }
  axis: { line: ResolvedStroke; tick: ResolvedStroke & { length: number }; grid: ResolvedStroke & { dash?: string }; baseline: ResolvedStroke }
  legend: { swatch: "mark" | "square" | "circle" | "line"; swatchSize: number }
  marks: {
    bar: { bandPadding: number; maxWidth?: number; cornerRadius: number }
    line: { width: number; pointRadius: number }
    point: { radius: number; opacity: number }
  }
  selection: { color: string; opacity: number; strokeWidth: number }
  tooltip: { background: string; text: string; border?: string; radius: number; fontSize?: number; shadow?: string; padding: string }
  dataStates: Record<"pending" | "projected", Record<"fill" | "line" | "point", Record<string, unknown>>>
  /** Each role's custom property and the value the theme gives it. */
  variables: Record<`--semiotic-${string}`, string>
  diagnostics: ThemeDiagnostic[]
}

/** A theme or style rule the engine refused, with where and why. */
export class ThemeError extends HostError<{ error: string, code: string, path: string, detail: string }> {
  constructor(readonly error: string, override readonly code: string, readonly path: string, readonly detail: string) {
    super({ error, code, path, detail }, `${error}${path ? ` at ${path}` : ""}: ${detail}`)
    this.name = "ThemeError"
  }
}

/**
 * A copy that can cross the engine's JSON boundary: `undefined` members are
 * left out, as `JSON.stringify` would, instead of failing the whole request.
 * Theme builders routinely leave optional fields undefined.
 */
export function plainJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => item === undefined ? null : plainJson(item)) as T
  if (value === null || typeof value !== "object") return value
  const copy: Record<string, unknown> = {}
  for (const [key, member] of Object.entries(value)) {
    if (member !== undefined && typeof member !== "function") copy[key] = plainJson(member)
  }
  return copy as T
}

/** Type a theme where it is written. The engine validates it when it is used. */
export function defineTheme<const T extends ThemeV1 | Semiotic3Theme>(theme: T): T {
  return plainJson(theme)
}

const concrete = /^var\(--[\w-]+, (.+)\)$/

/**
 * A role's CSS value under the theme's paint mode, by custom property name.
 * With cascade paint the page can override the property; otherwise the value
 * is the resolved one.
 */
export function themeValue(theme: ResolvedTheme, property: `--semiotic-${string}`): string | undefined {
  const value = theme.variables[property]
  if (value === undefined) return undefined
  if (theme.paint === "cascade") return `var(${property}, ${value})`
  return concrete.exec(value)?.[1] ?? value
}

/** Read the engine's concrete fallback for a paint channel on Canvas. */
export function canvasInk(value: string | null | undefined, fallback: string) {
  while (value?.startsWith("var(")) value = concrete.exec(value)?.[1]
  return value || fallback
}

/** Inline styles for a tooltip element, from the resolved theme. */
export function tooltipStyle(theme: ResolvedTheme): Record<string, string> {
  const value = (property: `--semiotic-${string}`) => themeValue(theme, property)
  const border = value("--semiotic-tooltip-border")
  const style: Record<string, string | undefined> = {
    background: value("--semiotic-tooltip-bg"),
    color: value("--semiotic-tooltip-text"),
    borderRadius: value("--semiotic-tooltip-radius"),
    padding: value("--semiotic-tooltip-padding"),
    fontFamily: value("--semiotic-font-family"),
    fontSize: value("--semiotic-tooltip-font-size") ?? "",
    boxShadow: value("--semiotic-tooltip-shadow") ?? "",
    border: border ? `1px solid ${border}` : ""
  }
  return Object.fromEntries(Object.entries(style).filter((entry): entry is [string, string] => entry[1] !== undefined))
}

/**
 * Publish a resolved theme's custom properties on an element, for page chrome
 * that should match its charts. Do not call this on a chart's own container
 * when the theme paints through the cascade: a property set there would hide
 * the page's override from the chart. Returns a function that removes them.
 */
export function applyThemeVariables(element: HTMLElement | SVGElement, theme: ResolvedTheme): () => void {
  const names = Object.keys(theme.variables) as Array<`--semiotic-${string}`>
  for (const name of names) element.style.setProperty(name, theme.variables[name])
  return () => { for (const name of names) element.style.removeProperty(name) }
}

/**
 * Assign the theme's categorical colors to a known category order, as the
 * `points.colors` map a scatterplot request takes. The order is the caller's:
 * a color stays with its category only while its position does.
 */
export function categoryColors(theme: ResolvedTheme, categories: readonly string[]): Record<string, string> {
  const palette = theme.colors.categorical
  return Object.fromEntries(categories.map((category, index) => [category, palette[index % palette.length]]))
}
