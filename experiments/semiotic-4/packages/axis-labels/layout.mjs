import {
  axisTickCandidates,
  prepareAxisLabels,
  prepareContextualAxisLabels
} from "./author.mjs"

function forGrid(options, axis, count) {
  const ticks = options.ticks ?? axisTickCandidates({ ...options, axis })
  let format = options.format
  if (
    !options.ticks &&
    !format &&
    !axis.tickFormat &&
    typeof options.scale?.tickFormat === "function"
  ) {
    // A scale's own numeric/calendar formatter is defined against its grid.
    // User callbacks can instead depend on the eventual surviving sequence.
    const formatter = options.scale.tickFormat(count)
    format = (value) => formatter(value)
  }
  return { ...options, axis, ticks, format }
}

function fixedGrids(options, input, count, horizontal) {
  const hints = [count]
  const axis = input.axis
  const explicit =
    options.ticks ||
    axis.tickValues ||
    axis.ticks !== undefined ||
    axis.tickCount !== undefined
  const nice = (axis.extent ?? options.axisExtent) !== "exact"
  if (
    !explicit &&
    nice &&
    typeof options.scale?.ticks === "function" &&
    !options.scale.bandwidth
  ) {
    // A coarser nice grid can have shorter strings and different landmarks.
    // Retain Semiotic's default five-tick hint as the ceiling.
    for (let hint = Math.min(4, count - 1); hint >= 2; hint--) hints.push(hint)
  }
  let prepared, blankPin
  const grids = []
  let measurements = 0
  for (const hint of hints) {
    const grid =
      hint === count ? input : forGrid(options, { ...axis, ticks: hint }, hint)
    if (
      hint !== count &&
      grid.ticks.length * (horizontal && axis.autoRotate ? 2 : 1) +
        measurements >
        65536
    )
      continue
    let next
    try {
      next = prepareAxisLabels(grid)
    } catch (error) {
      // Built-in scale formatters may hide a required tick on just one grid.
      if (error.code !== "requiredLabelHasNoText") throw error
      blankPin = error
      continue
    }
    grids.push(...next.plans.map(() => hint))
    measurements += next.request.plans.reduce(
      (sum, p) => sum + p.labels.length,
      0
    )
    if (!prepared) prepared = next
    else {
      prepared.plans.push(...next.plans)
      prepared.request.plans.push(...next.request.plans)
    }
  }
  if (!prepared) throw blankPin
  return { prepared, grids }
}

function contextualPlans(input, solve, horizontal) {
  const candidates = []
  // Frozen winners are often good irregular proposals. Every proposed sequence
  // gets formatted and measured again before it may appear in the output.
  if (
    input.ticks.length > 5 &&
    input.ticks.length * (horizontal && input.axis.autoRotate ? 2 : 1) <= 65536
  ) {
    try {
      const frozen = prepareAxisLabels(input)
      for (const [i, plan] of frozen.request.plans.entries()) {
        try {
          const choice = solve({ gap: frozen.request.gap, plans: [plan] })
          candidates.push(
            choice.selected.map((j) => frozen.plans[i].labels[j].index)
          )
        } catch (error) {
          if (error.code !== "requiredLabelsCannotFit") throw error
        }
      }
    } catch (error) {
      if (error.code !== "requiredLabelHasNoText") throw error
    }
  }
  function* proposals() {
    if (input.candidateSelections) yield* input.candidateSelections
    yield* candidates
  }
  return prepareContextualAxisLabels({
    ...input,
    candidateSelections: proposals()
  })
}

/**
 * Select ready-to-paint labels for an already constructed scale. Supply solve
 * from createAxisSolver and a measure callback using the final paint settings.
 * The returned request and result can be replayed with Lean.
 */
export function layoutAxisLabels({
  solve,
  formatContext = "auto",
  ...options
}) {
  if (!["auto", "fixed", "survivors"].includes(formatContext))
    throw new TypeError("formatContext")
  const axis = options.axis ?? {}
  const horizontal = axis.orient !== "left" && axis.orient !== "right"
  const requested = axis.ticks ?? axis.tickCount ?? 5
  const count =
    (axis.extent ?? options.axisExtent) === "exact"
      ? Math.max(2, requested)
      : Math.min(
          requested,
          Math.max(
            2,
            Math.floor((options.size ?? Infinity) / (horizontal ? 70 : 30))
          )
        )
  const input = forGrid(options, axis, count)
  const dependsOnSurvivors =
    (horizontal && typeof (axis.tickFormat ?? options.format) === "function") ||
    !!axis.landmarkTicks ||
    axis.tickAnchor === "edges"
  const contextual =
    formatContext === "survivors" ||
    (formatContext === "auto" && dependsOnSurvivors)
  const { prepared, grids } = contextual
    ? { prepared: contextualPlans(input, solve, horizontal), grids: null }
    : fixedGrids(options, input, count, horizontal)
  let result
  try {
    result = solve(prepared.request)
  } catch (error) {
    if (error.code !== "requiredLabelsCannotFit") throw error
    const message =
      prepared.scope === "regular-subsets"
        ? "Required labels cannot fit together in the measured alternatives."
        : "Required labels cannot fit together with the permitted settings."
    throw Object.assign(new Error(message, { cause: error }), {
      code: error.code,
      scope: prepared.scope,
      request: prepared.request
    })
  }
  const plan = prepared.plans[result.plan]
  return {
    request: prepared.request,
    result,
    scope: prepared.scope,
    angle: plan.angle,
    gridHint: grids?.[result.plan] ?? count,
    labels: result.selected.map((index) => plan.labels[index])
  }
}
