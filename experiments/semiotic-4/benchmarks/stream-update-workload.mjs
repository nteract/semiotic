export function workload({ size, domain, batch, iterations }) {
  // The moving-domain single-row case matches browser-workload.mjs, including
  // initial modulo-997 y values and the y coordinate of each new observation.
  const point = (id, y) => domain === "moving" ? { id, x: id, y }
    : { id, x: id % 2, y: id % 2 }
  const rows = Array.from({ length: size }, (_, id) => point(id, (id * 71) % 997))
  const initial = { version: 2, capacity: size, plot: { width: 480, height: 240 },
    commands: [{ op: "replace", expectedRevision: 0, rows }] }
  const commands = Array.from({ length: iterations }, (_, i) => {
    const rows = Array.from({ length: batch }, (_, j) => {
      const offset = i * batch + j
      return point(size + offset, offset)
    })
    const expectedRevision = i + 1
    return batch === 1 ? { op: "append", expectedRevision, row: rows[0] }
      : { op: "appendBatch", expectedRevision, rows }
  })
  return { initial, commands }
}
