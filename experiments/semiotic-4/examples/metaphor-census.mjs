import { assessMetaphor } from "../packages/communication/metaphors.mjs"
import { studies, evaluate } from "./metaphor-atlas.mjs"

const includes = (set, subset) => subset.every(id => set.includes(id))
const unique = xs => [...new Set(xs)]

// Screen descriptors separately from the observed handbook layers. A pair
// qualifies if one source layer transfers all its frames to a single target
// layer, and one extra independent reading accounts for the entire gain.
export function screen(charts, frames, tasks) {
  const required = new Map(frames.map(f => [f.id, f.requires]))
  const implies = (a,b) => includes(required.get(a), required.get(b))
  const lessons = [], isolated = []
  let overlap = 0, retention = 0
  for (const a of charts) {
    for (const b of charts) {
      if (a.id === b.id) continue
      let shares = false, keeps = false
      const gains = new Set()
      for (const left of a.layers) for (const right of b.layers) {
        if (!left.length) continue
        if (left.some(id => right.includes(id))) shares = true
        if (!includes(right, left)) continue
        keeps = true
        const extra = right.filter(id => !left.includes(id))
        for (const id of extra) if (extra.every(other => implies(id,other))) gains.add(id)
      }
      overlap += Number(shares)
      retention += Number(keeps)
      if (gains.size) lessons.push({ source: a.id, target: b.id, gains: [...gains] })
    }
  }
  for (const f of frames) {
    const examples = charts.filter(c => c.layers.some(layer => layer.includes(f.id)))
    if (!lessons.some(l => l.gains.includes(f.id))) isolated.push({ frame: f.id, examples: examples.length })
  }
  const intent = tasks.map(({ id, readings }) => ({ id,
    examples: charts.filter(c => c.layers.some(layer => includes(layer, readings))).map(c => c.id) }))
  return { count: charts.length, pairs: charts.length * (charts.length-1), overlap, retention, lessons, isolated, intent }
}

export function layers(profiles) {
  return Object.entries(profiles).map(([id, profile]) => ({
    id, layers: unique(profile.matches.flatMap(m => m.layers)).map(layer =>
      profile.matches.filter(m => m.layers.includes(layer)).map(m => m.frame))
  }))
}

const count = xs => new Set(xs).size

export function survey() {
  const pairs = []
  for (const s of studies) for (const [i, a] of s.charts.entries()) for (const [j, b] of s.charts.entries()) {
    if (i === j || a.feature || b.feature) continue
    const r = evaluate(s,i,j)
    const { shared, lost, gained } = r.weightByRole
    const status = !shared ? "no named anchor" : lost && gained ? "trade" :
      lost ? "contraction" : gained ? "extension" : "same answers"
    pairs.push({ study: s.id, source: a.label, target: b.label, status, roles: r.weightByRole,
      classes: Object.fromEntries(Object.entries(r.classes).map(([id, labels]) => [id,count(labels)])),
      answers: r.answers.map(q => ({ id: q.id, role: q.role, from: q.from, to: q.to, together: q.together })) })
  }
  return pairs
}

// Search all logically closed layer signatures, counted once regardless
// of how many charts draw them. A new layer can connect to either side
// of an existing lesson. Never credit two-step paths as direct links.
export function opportunities(configs, frames) {
  const key = xs => [...xs].sort().join("+")
  const close = ids => {
    const facts = new Set(frames.filter(f => ids.includes(f.id)).flatMap(f => f.requires))
    return frames.filter(f => f.requires.every(r => facts.has(r))).map(f => f.id)
  }
  const current = new Set(configs.flatMap(c => c.layers.filter(x => x.length).map(key)))
  const missing = new Map()
  const edges = []
  const note = (shape, side, other, gain) => {
    if (!missing.has(shape)) missing.set(shape, { shape, before: [], after: [] })
    missing.get(shape)[side].push({ other, gain })
  }
  let possible = 0, closed = 0
  for (let mask = 1; mask < 2 ** frames.length; mask++) {
    const left = frames.filter((_, i) => mask & (1 << i)).map(f => f.id)
    const a = key(left)
    if (a !== key(close(left))) continue
    closed++
    for (const { id } of frames) {
      if (left.includes(id)) continue
      const b = key(close([...left, id]))
      possible++
      if (current.has(a) && current.has(b)) edges.push({ source: a, target: b, gain: id })
      else if (current.has(a)) note(b,"before",a,id)
      else if (current.has(b)) note(a,"after",b,id)
    }
  }
  const frequencies = new Map([...current].map(k => [k, configs.filter(c => c.layers.some(l => key(l) === k)).length]))
  const ranked = [...missing.values()].map(x => ({ ...x, added: x.before.length + x.after.length,
    weighted: [...x.before,...x.after].reduce((n, link) => n + frequencies.get(link.other), 0) }))
    .sort((a,b) => b.added-a.added || (a.shape < b.shape ? -1 : 1))
  return { closed, possible, observed: current.size, edges, ranked }
}

// Test one extra scalar disclosure without directly giving away the goal.
// Failed trials are useful too. The offered menu is deliberately small.
export function repairs() {
  return studies.map(s => {
    const base = s.charts[0].columns
    const solved = ids => {
      const test = assessMetaphor({ signals: s.signals, source: [], target: ids, questions: [{ id: s.goal }] })
      return !test.answers[0].to
    }
    const options = Object.keys(s.signals).filter(id => !base.includes(id) && id !== s.goal &&
      s.signals[id].every(x => !Array.isArray(x)) && !solved([id]))
    return { id: s.id, goal: s.goal, base, already: solved(base), options,
      working: options.filter(k => solved([...base,k])),
      existing: s.charts.filter(c => !c.feature && solved(c.columns)).map(c => c.label) }
  })
}
