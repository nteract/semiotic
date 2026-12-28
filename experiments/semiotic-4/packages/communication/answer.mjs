import { groundingDecision } from "./grounding.mjs"
import { checkBarContributors, readPage, sameDescription, validId } from "./answer-scene.mjs"
import { windowExceeds } from "./window-threshold.mjs"

const keys = {
  overview: ["kind"], table: ["kind"], lookup: ["kind", "id"],
  compare: ["kind", "column", "left", "right"], extreme: ["kind", "column", "operation"],
  "window-threshold": ["kind", "id", "quantifier", "threshold"]
}

function readRequest(request) {
  if (!request || typeof request !== "object" || Array.isArray(request) ||
      !Object.hasOwn(request, "sourceId") || typeof request.sourceId !== "string" || !request.sourceId.trim() ||
      Object.keys(request).some(key => !["sourceId", "expectedRevision", "expectedGeneration", "question"].includes(key))) {
    throw new TypeError("Expected a chart answer request with a sourceId")
  }
  const q = request.question
  if (!q || typeof q !== "object" || typeof q.kind !== "string" || !Object.hasOwn(keys, q.kind) ||
      Object.keys(q).length !== keys[q.kind].length || !keys[q.kind].every(field => Object.hasOwn(q, field))) {
    throw new TypeError("Unknown or incomplete chart question")
  }
  if ((q.kind === "lookup" && !validId(q.id)) || (q.kind === "compare" && (!validId(q.left) || !validId(q.right))) ||
      (Object.hasOwn(q, "column") && q.column !== 0 && q.column !== 1) ||
      (q.kind === "extreme" && !["min", "max"].includes(q.operation)) ||
      (q.kind === "window-threshold" && (!validId(q.id) || !["any", "all"].includes(q.quantifier) ||
        !Number.isFinite(q.threshold)))) throw new TypeError("Invalid chart question operands")
  const result = { sourceId: request.sourceId, question: { ...q } }
  if (Object.hasOwn(request, "expectedRevision")) {
    const revision = request.expectedRevision
    if (revision !== null && (!Number.isSafeInteger(revision) || revision < 0)) throw new TypeError("Invalid expected revision")
    result.expectedRevision = revision
  }
  // A replacement can repeat a revision number. The generation tells them apart.
  if (Object.hasOwn(request, "expectedGeneration")) {
    const generation = request.expectedGeneration
    if (!Number.isSafeInteger(generation) || generation < 0) throw new TypeError("Invalid expected generation")
    result.expectedGeneration = generation
  }
  return result
}

function targets(q) {
  if (q.kind === "lookup" || q.kind === "window-threshold") return [q.id]
  if (q.kind === "compare") return [q.left, q.right]
  return []
}

function nativeLabel(value, fallback) {
  const text = String(value)
  return text.trim() && Array.from(text).length <= 120 && !/[\p{Cc}\p{Cs}\ufffe\uffff]/u.test(text) ? text : fallback
}

function barAnswer(title, measure, values) {
  return { version: 4, chart: "bar", plot: { width: 440, height: 220 }, title: nativeLabel(title, "Chart answer"),
    axes: { x: { label: "Source" }, y: { label: nativeLabel(measure, "Value") } },
    rows: values }
}

function valueChart(rows, column, source) {
  const values = rows.map(row => {
    const fallback = nativeLabel(row.id, "Row " + (row.rowIndex + 1))
    const caption = column === 1 && typeof row.cells[0] === "string" ? nativeLabel(row.cells[0], fallback) : fallback
    return { id: "row-" + row.rowIndex, category: caption, value: row.cells[column] }
  })
  if (values.length === 2 && values[0].category === values[1].category) {
    values.forEach((value, i) => {
      const row = "Row " + (rows[i].rowIndex + 1)
      value.category = nativeLabel(value.category + " (" + row + ")", row)
    })
  }
  const chart = barAnswer(source.title, source.columns[column], values)
  for (const [index, row] of rows.entries()) {
    const dataState = row.details?.dataState
    if (dataState) {
      chart.styleRules ??= []
      chart.styleRules.push({ when: { field: "id", eq: values[index].id }, style: { dataState } })
    }
  }
  return chart
}

function stateLabel(row) {
  return row.details?.dataState ? " (" + row.details.dataState + ")" : ""
}

function rowText(row, source) {
  const bin = row.details?.bin
  if (source.basis === "aggregate" && bin) {
    const dimensions = bin.dimensions.map(d => d.field + " " + d.label)
    const count = bin.count + (bin.count === 1 ? " observation" : " observations")
    if (bin.aggregation !== "count") dimensions.push(source.columns[1] + " " + row.cells[1])
    return [...dimensions, count].join(", ") + stateLabel(row)
  }
  const values = row.cells.map((value, i) => source.columns[i] + ": " + (value === null ? "missing" : String(value)))
  if (row.details?.barTrace) {
    const { aggregate, inputs, revision, unit, denominator } = row.details.barTrace
    const label = !inputs.length ? "filled zero" : aggregate === "identity" ? "reading" : aggregate
    values.push(label + " in " + unit + " from " + inputs.length +
      (inputs.length === 1 ? " record" : " records") + " at source revision " + revision)
    if (denominator !== undefined) values.push("stack total magnitude " + denominator + " " + unit)
  }
  if (row.details?.sizeLabel !== undefined) {
    values.push(row.details.sizeLabel + ": " + (row.details.size ?? "missing"))
    if (row.details.coincident) values.push("Other points at these coordinates: " + row.details.coincident)
  }
  const observed = row.plotted ? "" : " (omitted from " + sourceSurface(source.basis) + ")"
  const description = String(row.id) + " — " + values.join(", ") + stateLabel(row) + observed
  const relations = row.details?.relationships
  if (!relations) return description
  if (relations.kind === "hierarchy") {
    const path = [...relations.ancestors, row.id].join(" › ")
    const children = relations.children.length ? "Children " + relations.children.join(", ") : "Leaf"
    return description + ". Path " + path + ". " + children + "."
  }
  const links = relations.kind === "link" ? [relations.link] : relations.links
  return description + ". " + (links.length ? links.map(link =>
    link.id + " (" + link.source + " → " + link.target + ", " + link.value +
      (link.startTime === undefined ? "" : ", " + link.startTime + "–" + link.endTime) + ")"
  ).join(", ") : "No incident links") + "."
}

function sourceSurface(basis) {
  return basis === "layout" ? "the layout" : basis === "projection" ? "this measure" : "the chart"
}

function representedVerb(basis) {
  return basis === "layout" ? "positioned" : basis === "projection" ? "represented" : "plotted"
}

function describeCoverage(source) {
  const drawn = representedVerb(source.basis)
  let text = source.drawnRowCount + " " + drawn + " and " + source.omittedRowCount +
    " omitted out of " + source.totalRows + " " + source.scope + "."
  const counts = source.observations
  if (counts) text += " Of " + counts.retained + " retained observations, " + counts.counted +
    " were counted and " + counts.omitted + " were omitted."
  return text
}

// A tie can span the table. The count is exact and the citations are bounded.
const MAX_TIED_CITATIONS = 8

const explanations = {
  "stale-source": "The source changed. Request an answer from the current chart.",
  incomplete: "The observed rows do not establish the requested result.",
  "not-found": "At least one requested ID is absent from the retained rows.",
  "non-numeric": "At least one requested cell has no numeric value.",
  "no-plotted-values": "No plotted row contains a numeric value in this column."
}

function answer(source, request, generation, sameSource = true) {
  const q = request.question
  const complete = source.offset === 0 && source.nextOffset === null
  if (["BarChart", "GroupedBarChart", "StackedBarChart"].includes(source.component))
    checkBarContributors(source.rows, complete)
  const ids = targets(q)
  const matches = ids.map(id => source.rows.find(row => row.id === id)).filter(Boolean)
  const numeric = matches.filter(row => Number.isFinite(row.cells[q.column])).length
  // state() tracks the drawing. A replacement can already supply new rows
  // while their presentation is paused on the preceding dataset.
  const committed = source.generation ?? generation
  const status = groundingDecision({
    sameSource: sameSource && (!Object.hasOwn(request, "expectedRevision") || request.expectedRevision === source.revision) &&
      (!Object.hasOwn(request, "expectedGeneration") || request.expectedGeneration === committed),
    complete, needsComplete: q.kind === "extreme", matched: matches.length, required: ids.length,
    numeric, needsNumeric: q.kind === "compare"
  })
  const stamp = { id: request.sourceId, revision: source.revision, component: source.component, basis: source.basis }
  if (committed !== undefined) stamp.generation = committed
  const result = {
    version: 1, source: stamp, question: q, status, text: explanations[status] ?? "",
    coverage: { offset: source.offset, observedRows: source.rows.length, totalRows: source.totalRows, complete },
    evidence: { scope: source.scope, drawnRowCount: source.drawnRowCount, omittedRowCount: source.omittedRowCount,
      markCount: source.markCount, ...(source.observations && { observations: source.observations }),
      ...(source.presentation && { presentation: source.presentation }), ...(source.measure && { measure: source.measure }) },
    table: { columns: source.columns, rows: [] }, citations: [], chart: null, annotations: []
  }
  if (status === "stale-source" || status === "incomplete" || status === "not-found") return result
  let witnesses = [...new Set(matches)]
  // Rows the answer rests on. Each is cited. Only a witness can carry a callout.
  let cited
  if (q.kind === "overview") {
    result.text = describeCoverage(source)
    const verb = representedVerb(source.basis)
    const label = verb[0].toUpperCase() + verb.slice(1)
    result.chart = barAnswer(source.title, source.scope, [
      { id: "drawn", category: label, value: source.drawnRowCount },
      { id: "omitted", category: "Omitted", value: source.omittedRowCount }
    ])
  } else if (q.kind === "table") {
    result.table.rows = source.rows
    result.text = "Showing " + source.rows.length + " of " + source.totalRows + " " + source.scope + "."
  } else if (q.kind === "lookup") {
    result.text = rowText(matches[0], source)
    if (matches[0].plotted && Number.isFinite(matches[0].cells[1])) result.chart = valueChart(matches, 1, source)
  } else if (q.kind === "compare" && status === "answered") {
    const [left, right] = matches.map(row => row.cells[q.column])
    const relation = left < right ? "less" : left > right ? "greater" : "equal"
    result.comparison = { relation, difference: Number.isFinite(left - right) ? left - right : null }
    result.text = source.columns[q.column] + ": " + String(q.left) + stateLabel(matches[0]) + " (" + left + ") " +
      ({ less: "<", greater: ">", equal: "=" })[relation] + " " + String(q.right) + stateLabel(matches[1]) + " (" + right + ")."
    if (witnesses.some(row => !row.plotted)) result.text += " The comparison includes a row omitted from " + sourceSurface(source.basis) + "."
    result.chart = valueChart(witnesses, q.column, source)
  } else if (q.kind === "window-threshold") {
    const window = matches[0].details?.window
    if (!window?.sampleRange) {
      result.status = "incomplete"
      result.text = "This row has no recorded range for the samples contributing to the window."
      return result
    }
    const exceeded = windowExceeds(q.quantifier, window.sampleRange, q.threshold)
    result.threshold = { exceeded, window: { ...window, sampleRange: { ...window.sampleRange } } }
    const statement = q.quantifier === "any"
      ? (exceeded ? "At least one sample exceeded " : "No sample exceeded ")
      : (exceeded ? "Every sample exceeded " : "At least one sample was at or below ")
    result.text = statement + q.threshold + " in [" + window.start + ", " + window.end + "). " +
      window.count + " contributing samples at this revision" + (window.partial ? " (partial window)" : "") + stateLabel(matches[0]) + "."
  } else if (q.kind === "extreme") {
    const tied = []
    let ties = 0
    let unplotted = 0
    for (const row of source.rows) {
      const value = row.cells[q.column]
      if (!Number.isFinite(value)) continue
      if (!row.plotted) { unplotted++; continue }
      const best = tied[0]?.cells[q.column]
      if (!tied.length || (q.operation === "min" ? value < best : value > best)) {
        tied.length = 0
        ties = 0
      } else if (value !== best) continue
      ties++
      if (tied.length < MAX_TIED_CITATIONS) tied.push(row)
    }
    const best = tied[0]
    if (!best) {
      result.status = "no-plotted-values"
      result.text = source.basis === "render" ? explanations[result.status] : "No " + source.scope + " have a numeric value in this column."
      return result
    }
    witnesses = [best]
    cited = tied
    result.extreme = { value: best.cells[q.column], tiedRows: ties }
    // Say which rows were compared whenever some with a value were left out.
    const population = source.basis === "render" ? "plotted numeric rows"
      : unplotted ? representedVerb(source.basis) + " " + source.scope : source.scope
    const name = source.basis === "aggregate" && best.details?.bin ? best.cells[0] : best.id
    result.text = (q.operation === "min" ? "Minimum " : "Maximum ") + source.columns[q.column] +
      " among " + population + ": " + best.cells[q.column] + " (" + String(name) + ")" + stateLabel(best) + "."
    if (ties > 1) result.text += " " + ties + " rows share this value."
    if (ties > cited.length) result.text += " The first " + cited.length + " are cited."
    result.chart = valueChart(witnesses, q.column, source)
  }
  cited ??= witnesses
  if (cited.length) {
    result.table.rows = cited
    for (const row of cited) {
      result.citations.push({ id: row.id, rowIndex: row.rowIndex, cells: [...row.cells], plotted: row.plotted,
        ...(row.details?.dataState && { dataState: row.details.dataState }),
        ...(row.details?.relationships && { relationships: row.details.relationships }) })
      // Mounted bins have real targets. A headless aggregate or a zero-area
      // rectangle can support a citation without providing an anchor.
      const mountedBin = source.basis === "aggregate" && source.presentation && row.details?.bin &&
        row.shape?.kind === "rect" && row.shape.width > 0 && row.shape.height > 0
      if (result.status === "answered" && witnesses.includes(row) && row.plotted && (source.basis === "render" || mountedBin)) {
        const label = q.kind === "extreme" || q.kind === "window-threshold" ? result.text : rowText(row, source)
        result.annotations.push({ type: "callout", pointId: row.id, label })
      }
    }
  }
  return result
}

export function answerChart(page, request) {
  return answer(readPage(page), readRequest(request))
}

export async function observeChartAnswer(owner, input, options = {}) {
  return observe(owner, readRequest(input), options, false)
}

// A linked table is evidence for the whole comparison. A standalone table
// remains one page so a reader can browse without loading the entire source.
async function observe(owner, request, options, linked) {
  const { signal, pageSize = 100, maxRows = 2048 } = options
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 512 ||
      !Number.isInteger(maxRows) || maxRows < 1 || maxRows > 50000) throw new RangeError("Invalid answer page or row budget")
  const { generation, sourceRevision } = owner.state?.() ?? {}
  const seen = new Set()
  const required = targets(request.question)
  let observed
  let offset = 0
  let drawn = 0
  for (;;) {
    signal?.throwIfAborted()
    const limit = Math.min(pageSize, maxRows - offset)
    const scene = await owner.semanticScene(offset, limit)
    signal?.throwIfAborted()
    if (linked && scene === null) return null
    const page = readPage(scene)
    const current = owner.state?.()
    if (current?.generation !== generation || current?.sourceRevision !== sourceRevision ||
        (observed && !sameDescription(observed, page))) {
      return answer(observed ?? page, request, generation, false)
    }
    if (page.offset !== offset || page.rows.length > limit) throw new TypeError("Unexpected semantic page bounds")
    for (const row of page.rows) {
      if (seen.has(row.id)) throw new TypeError("Duplicate source ID across semantic pages")
      seen.add(row.id)
      drawn += Number(row.plotted)
    }
    if (observed) {
      observed.rows.push(...page.rows)
      observed.nextOffset = page.nextOffset
    } else observed = page
    if (drawn > page.drawnRowCount || seen.size - drawn > page.omittedRowCount) throw new TypeError("Inconsistent semantic row counts")
    if (Object.hasOwn(request, "expectedRevision") && request.expectedRevision !== page.revision) break
    if (Object.hasOwn(request, "expectedGeneration") && request.expectedGeneration !== (page.generation ?? generation)) break
    if (request.question.kind === "overview" || (!linked && request.question.kind === "table") || page.nextOffset === null ||
        seen.size >= maxRows || (required.length && required.every(id => seen.has(id)))) break
    // A one-shot native report has no epoch across independent page reads.
    if (page.revision === null && generation === undefined) break
    offset = page.nextOffset
  }
  return answer(observed, request, generation)
}

/** Answer one question per named view from a single linked publication. */
export async function observeLinkedAnswers(links, questions, { signal, pageSize, maxRows } = {}) {
  signal?.throwIfAborted()
  if (!questions || typeof questions !== "object" || Array.isArray(questions) || !Object.keys(questions).length)
    throw TypeError("Expected questions keyed by linked view")
  const requests = Object.entries(questions).map(([sourceId, question]) => readRequest({ sourceId, question }))
  const reading = links.reading()
  if (!reading) return { status: "stale-source" }
  const entries = []
  for (const request of requests) {
    const view = request.sourceId
    const owner = { semanticScene: (offset, limit) => reading.page(view, offset, limit) }
    const result = await observe(owner, request, { signal, pageSize, maxRows }, true)
    signal?.throwIfAborted()
    if (!result || !reading.isCurrent()) return { status: "stale-source" }
    if (result.status !== "answered") return { status: result.status, view }
    if (request.question.kind === "table" && !result.coverage.complete) return { status: "incomplete", view }
    entries.push([view, result])
  }
  return { status: "answered", scope: reading.scope, answers: Object.fromEntries(entries),
    isCurrent: reading.isCurrent, members: reading.members }
}

function sameJson(expected, supplied) {
  if (expected === supplied) return true
  if (!expected || !supplied || typeof expected !== "object" || typeof supplied !== "object" ||
      Array.isArray(expected) !== Array.isArray(supplied)) return false
  const fields = Object.keys(expected)
  return fields.length === Object.keys(supplied).length && fields.every(key =>
    Object.hasOwn(supplied, key) && sameJson(expected[key], supplied[key]))
}

// An answer observed over several pages is checked against the same pages:
// consecutive from the first row, and all describing one source.
function stitch(pages) {
  let observed
  for (const input of pages) {
    const page = readPage(input)
    if (!observed) observed = page
    else {
      if (observed.nextOffset !== page.offset || !sameDescription(observed, page)) throw new TypeError("Pages do not continue one source")
      observed.rows.push(...page.rows)
      observed.nextOffset = page.nextOffset
    }
  }
  if (!observed) throw new TypeError("Expected at least one semantic page")
  if (new Set(observed.rows.map(row => row.id)).size !== observed.rows.length) throw new TypeError("Duplicate source ID across semantic pages")
  const drawn = observed.rows.reduce((count, row) => count + Number(row.plotted), 0)
  if (drawn > observed.drawnRowCount || observed.rows.length - drawn > observed.omittedRowCount) {
    throw new TypeError("Inconsistent semantic row counts")
  }
  return observed
}

export function verifyChartAnswer(previous, currentPage, source) {
  const sourceId = typeof source === "string" ? source : source?.id
  try {
    const generation = typeof source === "string" ? undefined : source?.generation
    const pages = Array.isArray(currentPage) ? currentPage : [currentPage]
    const first = pages[0]
    if (previous?.version !== 1 || !previous.source || previous.source.id !== sourceId ||
        previous.source.revision !== first.sourceRevision || previous.source.component !== first.evidence.component ||
        previous.source.generation !== (generation === undefined ? first.sourceGeneration : generation) ||
        (first.sourceGeneration !== undefined && previous.source.generation !== first.sourceGeneration)) return false
    const current = answer(stitch(pages), readRequest({ sourceId, question: previous.question }), previous.source.generation)
    return sameJson(current, previous)
  } catch { return false }
}

export function resolveAnswerAnnotation(previous, currentPage, source) {
  if (!verifyChartAnswer(previous, currentPage, source)) return []
  return previous.annotations.map(note => ({ ...note }))
}

export async function annotateChartAnswer(owner, request, options) {
  const answer = await observeChartAnswer(owner, request, options)
  options?.signal?.throwIfAborted()
  // A question the rows could not answer has nothing to show. It leaves the
  // callouts of the last answered one in place.
  if (answer.status !== "answered" || answer.source.revision === null) return { answer, applied: false }
  // The host compares both stamps again: a replacement during this await can
  // repeat the revision number under a new generation.
  const applied = await owner.setAnswerAnnotations(answer.annotations, answer.source.revision, answer.source.generation)
  return { answer, applied }
}
