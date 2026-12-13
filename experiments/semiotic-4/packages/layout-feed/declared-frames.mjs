import vocabulary from "./dist/frame-vocabulary.json" with { type: "json" }

// Every fact needed for a reading must be present on one layer.
export function declaredFrames(layers) {
  const matches = vocabulary.frames.flatMap(({ id, requires }) => {
    const witnesses = layers.filter(l => requires.every(f => l.facts.includes(f)))
    return witnesses.length ? [{ frame: id, layers: witnesses.map(l => l.id) }] : []
  })
  return { version: 1, origin: "declared", layers, matches }
}
