"use client"
import type { OrdinalCategoryPosition } from "../../stream/ordinalTypes"
import { useMemo } from "react"
import { normalizeGradient, type GradientConfig, type GradientInput } from "./gradient"
import { barStateFill } from "../../stream/ordinalSceneBuilders/barGradient"
import type { Datum } from "./datumTypes"
import type { Accessor, ChartAccessor } from "./types"
import type { SelectionHookResult } from "./selectionUtils"
import { wrapStyleWithSelection } from "./selectionUtils"
import { mergeShapeStyle } from "./mergeShapeStyle"
import { getColor } from "./colorUtils"
import { resolveDefaultFill, useThemeCategorical } from "./hooks"
import { makeRuleValueResolver, resolveStyleRules, type StyleRule } from "./styleRules"
import type { HatchFill } from "./hatchFill"
import type { Style } from "../../stream/types"

type PieceStyleValue = string | number | HatchFill | CanvasPattern | undefined
type PieceStyleObject = Record<string, PieceStyleValue>

/** The chart already applied pieceStyle through its selection and color layers. */
export function withoutOrdinalPieceStyle(frameProps: Datum) {
  return Object.fromEntries(Object.entries(frameProps).filter(([key]) => key !== "pieceStyle"))
}

export interface OrdinalPieceStyleOptions {
  gradientFill?: GradientConfig
  /** colorBy accessor — string field name or function */
  colorBy?: Accessor<string> | ChartAccessor<Datum, string>
  /** Resolved categorical color scale (typically from useChartSetup). */
  colorScale: ((v: string) => string) | undefined
  /** Top-level uniform `color` prop (BaseChartProps). Applied as a
   *  default-fill primitive when `colorBy` is unset. */
  color?: string
  /** Theme categorical palette (from useThemeCategorical). */
  themeCategorical: string[] | undefined
  /** colorScheme prop — array or string scheme name. */
  colorScheme?: string | string[] | Record<string, string>
  /** Stable category-index map for default-fill cycling. */
  categoryIndexMap: Map<string, number>
  /** User-supplied `frameProps.pieceStyle`, using the frame's known style shape. */
  userPieceStyle?: Style | ((d: Datum, category?: string, position?: OrdinalCategoryPosition) => Style)
  /** Top-level primitive props — applied last so they win over HOC base + user overlay. */
  stroke?: string
  strokeWidth?: number
  opacity?: number
  /** Static or per-datum defaults applied before color, caller styles, and primitive props. */
  baseStyleExtras?:
    | Record<string, string | number | undefined>
    | ((d: Datum, category?: string) => Record<string, string | number | undefined>)
  /** Use the resolved fill for missing summary strokes. */
  linkStrokeToFill?: boolean
  /** Cycle the default palette by category when colorBy is absent. */
  cycleByCategory?: boolean
  /** Selection hook output (typically `setup.effectiveSelectionHook`). */
  effectiveSelectionHook: SelectionHookResult | null | undefined
  /** Resolved selection config (typically `setup.resolvedSelection`). */
  resolvedSelection: import("./types").SelectionConfig | undefined
  /**
   * Declarative, threshold-aware style rules. Evaluated per piece and merged
   * on top of the resolved base fill (last-applicable rule wins per property).
   * The user's `frameProps.pieceStyle` still overrides these, and top-level
   * primitive props (`stroke`/`strokeWidth`/`opacity`) override everything.
   */
  styleRules?: ReadonlyArray<StyleRule>
  /**
   * Resolve the numeric value a threshold rule compares against for a datum
   * (typically the chart's `valueAccessor` output). Lets `{ when: { gt: 10 } }`
   * work with no `field` on the threshold.
   */
  resolveRuleValue?: (d: Datum, category?: string) => number | undefined
}

/** Apply chart defaults, style rules, caller styles, primitive props, then selection. */
export function useOrdinalPieceStyle(
  options: OrdinalPieceStyleOptions,
): (d: Datum, category?: string, position?: OrdinalCategoryPosition) => PieceStyleObject {
  const {
    gradientFill,
    colorBy,
    colorScale,
    color,
    themeCategorical,
    colorScheme,
    categoryIndexMap,
    userPieceStyle,
    stroke,
    strokeWidth,
    opacity,
    effectiveSelectionHook,
    resolvedSelection,
    cycleByCategory = false,
    baseStyleExtras,
    linkStrokeToFill = false,
    styleRules,
    resolveRuleValue,
  } = options

  const basePieceStyle = useMemo(() => {
    return (d: Datum, category?: string, position?: OrdinalCategoryPosition) => {
      const extras: Record<string, string | number | undefined> | undefined =
        typeof baseStyleExtras === "function"
          ? baseStyleExtras(d, category)
          : baseStyleExtras
      const baseStyle: PieceStyleObject = extras ? { ...extras } : {}
      const useFrameFill = baseStyle.fill === undefined && colorBy && !colorScale
      if (baseStyle.fill === undefined && !useFrameFill) {
        baseStyle.fill = colorBy && colorScale
          ? getColor(d, colorBy, colorScale)
          : resolveDefaultFill(color, themeCategorical, colorScheme, cycleByCategory ? category : undefined, categoryIndexMap)
      }
      const ruled = !useFrameFill && styleRules?.length
        ? resolveStyleRules(d, styleRules, { value: resolveRuleValue?.(d, category), category, ...position })
        : undefined
      const user = typeof userPieceStyle === "function" ? userPieceStyle(d, category, position) : userPieceStyle
      const tip = barStateFill(gradientFill, user?.dataState ?? ruled?.dataState)
      if (tip) baseStyle.fill = tip
      Object.assign(baseStyle, ruled)
      if (!useFrameFill && linkStrokeToFill && baseStyle.stroke === undefined && baseStyle.fill !== undefined) {
        baseStyle.stroke = baseStyle.fill
      }
      return Object.assign(baseStyle, user)
    }
  }, [gradientFill, colorBy, colorScale, color, themeCategorical, colorScheme, categoryIndexMap, cycleByCategory, baseStyleExtras, linkStrokeToFill, styleRules, resolveRuleValue, userPieceStyle])

  const mergedPieceStyle = useMemo(
    () => mergeShapeStyle(basePieceStyle, { stroke, strokeWidth, opacity }),
    [basePieceStyle, stroke, strokeWidth, opacity]
  )

  return useMemo(
    () => wrapStyleWithSelection(mergedPieceStyle, effectiveSelectionHook ?? null, resolvedSelection),
    [mergedPieceStyle, effectiveSelectionHook, resolvedSelection],
  )
}

type BarStyleSetup = Pick<OrdinalPieceStyleOptions, "colorScale" | "effectiveSelectionHook" | "resolvedSelection">

/** Bar families share the same color, selection, and rule-value resolution. */
export function useBarPieceStyle(
  options: Omit<OrdinalPieceStyleOptions, keyof BarStyleSetup | "themeCategorical" | "categoryIndexMap" | "resolveRuleValue">,
  { colorScale, effectiveSelectionHook, resolvedSelection }: BarStyleSetup,
  valueAccessor: Parameters<typeof makeRuleValueResolver>[0],
  gradientInput: GradientInput | undefined
) {
  const themeCategorical = useThemeCategorical()
  const categoryIndexMap = useMemo(() => new Map<string, number>(), [])
  const resolveRuleValue = useMemo(() => makeRuleValueResolver(valueAccessor), [valueAccessor])
  const gradientFill = useMemo(() => normalizeGradient(gradientInput), [gradientInput])
  const pieceStyle = useOrdinalPieceStyle({
    ...options, gradientFill, colorScale, effectiveSelectionHook, resolvedSelection,
    themeCategorical, categoryIndexMap, resolveRuleValue
  })
  return { pieceStyle, gradientFill }
}
