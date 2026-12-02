// Measure text in the paint host and pass only integer intervals to the portable solver.
const maxPlans = 64
const maxPerPlan = 50_000
const maxTotal = 65_536
const maxUint32 = 0xffff_ffff
const units = 64

function integer(value, max, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max)
    throw new RangeError(name)
  return value
}

function supportedValue(value) {
  return (
    typeof value === "string" ||
    Number.isFinite(value) ||
    (value instanceof Date && Number.isFinite(+value))
  )
}

function key(value) {
  return value instanceof Date ? +value : value
}

function horizontalAxis(axis) {
  return (
    axis.orient === undefined ||
    axis.orient === "bottom" ||
    axis.orient === "top"
  )
}

// Interpolate in value space, including Date-valued and reversed domains.
// A weighted sum avoids overflow when opposite-signed endpoints are far apart.
function exactValues(first, last, count) {
  const a = Number(first),
    b = Number(last)
  if (!Number.isFinite(a) || !Number.isFinite(b))
    throw new TypeError("exact extent requires a numeric or Date domain")
  if (a === b) return [first]
  return Array.from({ length: count }, (_, i) => {
    if (i === 0) return first
    if (i === count - 1) return last
    const t = i / (count - 1)
    const value = Number.isFinite(b - a) ? a + (b - a) * t : a * (1 - t) + b * t
    return first instanceof Date ? new Date(value) : value
  })
}

/** Generate candidates from an already constructed continuous or band scale. */
export function axisTickCandidates({
  scale,
  axis = {},
  horizontal = horizontalAxis(axis),
  size,
  axisExtent
}) {
  if (!Number.isFinite(size) || size < 0) throw new RangeError("size")
  if (
    !["nice", "exact", "rounded", undefined].includes(axis.extent ?? axisExtent)
  )
    throw new TypeError("extent")
  const domain = scale.domain()
  if (!domain.length || axis.visible === false) return []
  const first = domain[0],
    last = domain.at(-1)
  const band = typeof scale.bandwidth === "function"
  const width = band ? scale.bandwidth() : 0
  if (!Number.isFinite(width) || width < 0) throw new RangeError("bandwidth")
  const explicit = axis.tickValues !== undefined
  let values
  if (explicit) {
    if (!Array.isArray(axis.tickValues)) throw new TypeError("tickValues")
    values = axis.tickValues.slice()
  } else {
    const requested = integer(
      axis.ticks ?? axis.tickCount ?? 5,
      maxPerPlan,
      "tick count"
    )
    const exact = (axis.extent ?? axisExtent) === "exact"
    const count = exact
      ? Math.max(2, requested)
      : Math.min(
          requested,
          Math.max(2, Math.floor(size / (horizontal ? 70 : 30)))
        )
    if (!count) return []
    if (band) values = Array.from(domain)
    else if (exact) values = exactValues(first, last, count)
    else values = Array.from(scale.ticks(count))
    if (!band) {
      if (axis.includeMin && !values.some((v) => key(v) === key(first)))
        values.unshift(first)
      if (axis.includeMax && !values.some((v) => key(v) === key(last)))
        values.push(last)
    }
  }
  if (values.length > maxPerPlan)
    throw new RangeError("too many axis candidates")
  const validKeys = band ? new Set(domain.map(key)) : null
  const used = new Set()
  const ticks = []
  for (const value of values) {
    const k = key(value)
    if (
      !supportedValue(value) ||
      used.has(k) ||
      (validKeys && !validKeys.has(k))
    )
      continue
    const position = scale(value)
    if (!Number.isFinite(position)) continue
    const pixel = position + width / 2
    if (
      !Number.isFinite(pixel) ||
      (band && !explicit && (pixel < 0 || pixel > size))
    )
      continue
    used.add(k)
    ticks.push({
      value,
      pixel,
      domainMin: k === key(first),
      domainMax: k === key(last)
    })
  }
  if (horizontal && explicit) {
    const direction = scale(first) > scale(last) ? -1 : 1
    ticks.sort((a, b) => direction * (a.pixel - b.pixel))
  }
  return ticks
}

function numericValue(value) {
  if (typeof value !== "string") return Number(value)
  const text = value.trim()
  if (!text) return NaN
  const number = Number(text)
  if (!Number.isNaN(number)) return number
  // Match Semiotic's timezone-free calendar date keys, including single digits.
  const match = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(text)
  if (match) {
    const [, year, month, day = "1"] = match
    const date = new Date(0)
    date.setUTCFullYear(+year, +month - 1, +day)
    return date.getUTCFullYear() === +year &&
      date.getUTCMonth() === +month - 1 &&
      date.getUTCDate() === +day
      ? +date
      : NaN
  }
  return text.length >= 10 ? Date.parse(text) : NaN
}

function dateKey(value) {
  if (value instanceof Date) return value
  if (typeof value === "number" && value > 1e9) return new Date(value)
  if (typeof value === "string" && /^\d{4}-\d{1,2}(?:-|$)/.test(value)) {
    const ms = numericValue(value)
    if (Number.isFinite(ms)) return new Date(ms)
  }
  return null
}

function automaticLandmark(value, previous) {
  const now = dateKey(value),
    before = dateKey(previous)
  return (
    !!now &&
    (!before ||
      now.getFullYear() !== before.getFullYear() ||
      now.getMonth() !== before.getMonth())
  )
}

// The host can supply its existing formatter. For unauthored text, keep
// enough precision to distinguish neighboring numbers, and use UTC units
// appropriate to the date range instead of serializing full timestamps.
function defaultFormat(input) {
  if (input.length && input.every((tick) => tick.value instanceof Date)) {
    let lo = Infinity,
      hi = -Infinity,
      seconds = false,
      millis = false
    for (const { value } of input) {
      lo = Math.min(lo, +value)
      hi = Math.max(hi, +value)
      seconds ||= value.getUTCSeconds() > 0
      millis ||= value.getUTCMilliseconds() > 0
    }
    const span = hi - lo
    if (span < 86_400_000) {
      const two = (n) => String(n).padStart(2, "0")
      return (d) => {
        let text = two(d.getUTCHours()) + ":" + two(d.getUTCMinutes())
        if (seconds || millis || span < 300_000)
          text += ":" + two(d.getUTCSeconds())
        if (millis)
          text += "." + String(d.getUTCMilliseconds()).padStart(3, "0")
        return text
      }
    }
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec"
    ]
    const year = 31_560_000_000
    if (span < year)
      return (d) => months[d.getUTCMonth()] + " " + d.getUTCDate()
    if (span < 5 * year)
      return (d) => months[d.getUTCMonth()] + " " + d.getUTCFullYear()
    return (d) => String(d.getUTCFullYear())
  }
  let digits = 6
  for (let i = 1; i < input.length; i++) {
    const a = input[i - 1].value,
      b = input[i].value
    if (typeof a !== "number" || typeof b !== "number") continue
    const delta = Math.abs(b - a)
    if (delta > 0 && Number.isFinite(delta)) {
      digits = Math.max(
        digits,
        Math.ceil(Math.log10(Math.max(Math.abs(a), Math.abs(b)) / delta)) + 1
      )
    }
  }
  return (value) =>
    typeof value === "number" && !Number.isInteger(value)
      ? String(Number(value.toPrecision(Math.min(17, digits))))
      : String(value)
}

function configuration(options) {
  const {
    axis = {},
    ticks,
    measure,
    gap = 4,
    landmarkBonus = 2,
    rotationPenalty = 1,
    endpointBonus = 0
  } = options
  if (!Array.isArray(ticks) || ticks.length > maxPerPlan)
    throw new RangeError("axis candidates")
  if (typeof measure !== "function") throw new TypeError("measure")
  if (!Number.isFinite(gap) || gap < 0) throw new RangeError("gap")
  const spacing = integer(Math.ceil(gap * units), maxUint32, "gap")
  integer(landmarkBonus, maxUint32, "landmarkBonus")
  integer(endpointBonus, maxUint32, "endpointBonus")
  integer(rotationPenalty, maxUint32, "rotationPenalty")
  const horizontal = horizontalAxis(axis)
  const angles =
    horizontal && axis.autoRotate ? [0, axis.orient === "top" ? 45 : -45] : [0]
  const input = (axis.visible === false ? [] : ticks).map((tick, index) => {
    if (!Number.isFinite(tick.pixel) || !supportedValue(tick.value))
      throw new TypeError("invalid tick")
    const min = tick.domainMin ?? tick.isMin ?? index === 0,
      max = tick.domainMax ?? tick.isMax ?? index === ticks.length - 1
    return {
      ...tick,
      index,
      endpoint: min || max,
      required: !!(
        tick.required ||
        (min && axis.includeMin) ||
        (max && axis.includeMax)
      )
    }
  })
  const format = axis.tickFormat ?? options.format
  const fallbackFormat = format ? null : defaultFormat(input)
  return {
    axis,
    input,
    format,
    fallbackFormat,
    measure,
    spacing,
    horizontal,
    angles,
    landmarkBonus,
    endpointBonus,
    rotationPenalty
  }
}

function decorate(config, sequence) {
  const { axis, format, horizontal, landmarkBonus, endpointBonus } = config
  const values = sequence.map((tick) => numericValue(tick.value))
  return sequence.map((tick, i) => {
    const text = format
      ? horizontal
        ? format(tick.value, i, values)
        : format(tick.value)
      : (tick.label ?? config.fallbackFormat(tick.value))
    if (typeof text !== "number" && typeof text !== "string")
      throw new TypeError("tickFormat must return text or a number")
    const landmark =
      typeof axis.landmarkTicks === "function"
        ? !!axis.landmarkTicks(tick.value, i)
        : axis.landmarkTicks === undefined
          ? !!tick.landmark
          : !!axis.landmarkTicks &&
            automaticLandmark(tick.value, sequence[i - 1]?.value)
    const weight = integer(
      1 + (landmark ? landmarkBonus : 0) + (tick.endpoint ? endpointBonus : 0),
      maxUint32,
      "label weight"
    )
    return { ...tick, text: String(text), landmark, weight }
  })
}

// Fixed plans compare text on the full authored sequence. A pinned label takes
// precedence over an optional neighbor when their printed strings coincide.
function collapseRuns(labels) {
  const kept = []
  for (const label of labels) {
    const previous = kept.at(-1)
    if (!previous || previous.text !== label.text) kept.push(label)
    else if (label.required && previous.required) kept.push(label)
    else if (label.required) kept[kept.length - 1] = label
  }
  return kept
}

function addPlan(config, result, labels, angle, contextual) {
  let minimum = Infinity,
    maximum = -Infinity
  for (const label of labels) {
    minimum = Math.min(minimum, label.pixel)
    maximum = Math.max(maximum, label.pixel)
  }
  const { axis, horizontal, measure } = config
  const edges = axis.tickAnchor === "edges"
  const presentation = []
  const intervals = []
  for (const item of labels) {
    let anchor, baseline
    if (horizontal) {
      anchor = angle
        ? "end"
        : edges && item.pixel === minimum
          ? "start"
          : edges && item.pixel === maximum
            ? "end"
            : "middle"
      baseline = "auto"
    } else {
      anchor = axis.orient === "right" ? "start" : "end"
      baseline =
        edges && item.pixel === minimum
          ? "hanging"
          : edges && item.pixel === maximum
            ? "auto"
            : "middle"
    }
    const label = { ...item, angle, anchor, baseline }
    const box = measure(label, axis)
    const start = Math.floor(box.start * units),
      end = Math.ceil(box.end * units)
    if (
      !Number.isFinite(box.start) ||
      !Number.isFinite(box.end) ||
      box.start > box.end ||
      start < -0x8000_0000 ||
      end > 0x7fff_ffff
    ) {
      throw new RangeError(
        "label measurement does not fit the fixed-point axis"
      )
    }
    presentation.push(label)
    intervals.push({
      start,
      end,
      weight: item.weight,
      required: contextual || item.required
    })
  }
  result.plans.push({ angle, labels: presentation })
  result.request.plans.push({
    penalty: angle ? config.rotationPenalty : 0,
    labels: intervals
  })
}

function prepared(config, scope) {
  return { scope, plans: [], request: { gap: config.spacing, plans: [] } }
}

function printingError(code, scope) {
  return Object.assign(new Error(code), { code, scope })
}

/** Optimize among subsets of labels whose text, landmark status and anchors are frozen. */
export function prepareAxisLabels(options) {
  const config = configuration(options)
  const result = prepared(config, "fixed-labels")
  const formatted = decorate(config, config.input)
  if (formatted.some((label) => label.required && !label.text.trim())) {
    throw printingError("requiredLabelHasNoText", result.scope)
  }
  const labels = collapseRuns(formatted.filter((label) => label.text.trim()))
  if (labels.length * config.angles.length > maxTotal)
    throw new RangeError("too many axis measurements")
  for (const angle of config.angles)
    addPlan(config, result, labels, angle, false)
  return result
}

// Larger contextual axes use complete regular sequences at multiple strides
// and offsets. Always include the pins-only (or empty) fallback before spending
// the finite plan/label budget on other choices.
function regularSequences(input, limit, measurements, candidateSelections) {
  const subsets = [],
    seen = new Set()
  let used = 0
  function add(sequence) {
    if (subsets.length >= limit || used + sequence.length > measurements) return
    const id = sequence.map((tick) => tick.index).join(",")
    if (seen.has(id)) return
    seen.add(id)
    subsets.push(sequence)
    used += sequence.length
  }
  const pins = input.filter((tick) => tick.required)
  add(pins)
  if (candidateSelections) {
    let proposals = 0
    for (const selection of candidateSelections) {
      const proposed = new Set()
      let previous = -1
      for (const index of selection) {
        if (
          !Number.isSafeInteger(index) ||
          index <= previous ||
          index >= input.length
        )
          throw new RangeError(
            "candidateSelections indices must be unique, sorted and in bounds"
          )
        proposed.add(index)
        previous = index
      }
      add(input.filter((tick) => tick.required || proposed.has(tick.index)))
      if (++proposals >= limit || subsets.length >= limit) break
    }
  }
  add(input)
  // Round-robin offsets before increasing the density of sparse alternatives.
  const n = input.length
  for (let stride = 2; stride <= n && subsets.length < limit; stride *= 2) {
    for (const offset of [0, Math.floor(stride / 2)]) {
      add(input.filter((tick, i) => tick.required || i % stride === offset))
    }
  }
  for (
    let i = 0;
    i < n && subsets.length < limit && used + pins.length + 1 <= measurements;
    i++
  ) {
    if (!input[i].required)
      add([...pins, input[i]].sort((a, b) => a.index - b.index))
  }
  return subsets
}

/** Re-run callbacks and edge anchoring for the actual survivors in each proposed sequence. */
export function prepareContextualAxisLabels(options) {
  const config = configuration(options)
  const { input, angles } = config
  const optional = input.filter((tick) => !tick.required)
  const limit = Math.floor(maxPlans / angles.length)
  const measurements = Math.floor(maxTotal / angles.length)
  const combos = 2 ** optional.length
  const complete =
    combos <= limit &&
    combos * (input.length - optional.length / 2) <= measurements
  const result = prepared(config, complete ? "all-subsets" : "regular-subsets")
  let sequences
  if (complete) {
    const bits = new Map(optional.map((tick, bit) => [tick.index, 2 ** bit]))
    sequences = Array.from({ length: combos }, (_, mask) =>
      input.filter((tick) => tick.required || mask & bits.get(tick.index))
    )
  } else {
    if (input.filter((tick) => tick.required).length > measurements)
      throw new RangeError("too many required axis measurements")
    sequences = regularSequences(
      input,
      limit,
      measurements,
      options.candidateSelections
    )
  }
  // Complete plans preserve precisely the formatter's surviving values, index,
  // landmark state and physical edge anchors. Reject a sequence with repeated
  // neighboring text; deleting from it would change the formatter's own input.
  let hasReadablePins = false
  for (const sequence of sequences) {
    const labels = decorate(config, sequence)
    if (labels.some((label) => label.required && !label.text.trim())) continue
    hasReadablePins = true
    if (labels.some((label) => !label.text.trim())) continue
    if (
      labels.some(
        (label, i) =>
          i > 0 &&
          label.text === labels[i - 1].text &&
          !(label.required && labels[i - 1].required)
      )
    )
      continue
    for (const angle of angles) addPlan(config, result, labels, angle, true)
  }
  if (result.plans.length === 0) {
    throw printingError(
      hasReadablePins ? "noPrintableSequence" : "requiredLabelHasNoText",
      result.scope
    )
  }
  return result
}
