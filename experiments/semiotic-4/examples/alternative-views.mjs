import { assessMetaphor, suggestChartViews } from "../packages/communication/interop.mjs"

// Withhold every instrument that could answer the question on its own.
// Can more familiar, individually incomplete views recover the same answer?
export function partialViews(study, id) {
  const { signals } = study
  const questions = [{ id, required: true }]
  const views = study.charts.filter(c => !c.feature && assessMetaphor({
    signals, questions, source: c.columns, target: c.columns
  }).answers[0].from).map(c => ({ id: c.label, shows: c.columns, cost: 1 }))
  return views.length ? { signals, views, questions } : null
}

export function alternative(study, id) {
  const evidence = partialViews(study, id)
  return evidence && { ...suggestChartViews({ evidence }), partial: evidence.views.map(v => v.id) }
}
