// One directed link at most per pair. Only later stops can be reached.
// Each case is an entire network. Bit i denotes the service at pairs[i].
export function timetable(size) {
  const stops = "ABCD".slice(0, size).split("")
  const pairs = stops.flatMap((_, i) => stops.flatMap((_, j) => j > i ? [[i, j]] : []))
  const edges = Array.from({ length: 1 << pairs.length }, (_, mask) => pairs.map((_, i) => Boolean(mask & (1 << i))))
  const reachable = edges.map(direct => {
    const paths = stops.map(() => stops.map(() => false))
    pairs.forEach(([i, j], k) => { paths[i][j] = direct[k] })
    for (let k = 1; k < size - 1; k++)
      for (let i = 0; i < k; i++)
        for (let j = k + 1; j < size; j++) paths[i][j] ||= paths[i][k] && paths[k][j]
    return pairs.map(([i, j]) => paths[i][j])
  })
  const express = pairs.findIndex(([i, j]) => i === 0 && j === size - 1)
  const signals = {
    edges, reachable,
    links: edges.map(row => row.filter(Boolean).length),
    skips: edges.map(row => row.filter((yes, k) => yes && pairs[k][1] - pairs[k][0] === 2).length),
    direct: edges.map(row => row[express])
  }
  const views = [
    { id: "Reachable stops", shows: ["reachable"], cost: 1 },
    { id: "Link count", shows: ["links"], cost: 1 },
    { id: "Route diagram", shows: ["edges"], cost: 1, skills: ["arcs"] }
  ]
  // On three stops this count would simply publish the answer.
  if (size === 4) views.push({ id: "Skip one stop", shows: ["skips"], cost: 1, skills: ["skips"] })
  return { stops, pairs, express, evidence: { signals, views, questions: [{ id: "direct", required: true }] } }
}
