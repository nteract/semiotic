// What a reader may need to do with a chart, in the words the page shows.
// The IDs and questions are those of contracts/frame-vocabulary.json and the
// conditions of contracts/intent-vocabulary.json; a check keeps them equal.
export const aims = {
  measurements: ["Read values", "How large is this value?"],
  groups: ["See groups", "Which items belong together?"],
  sequences: ["Follow the order", "What comes before or after this observation?"],
  connections: ["Trace connections", "What is connected to this item?"],
  flows: ["Follow flows", "How much moves from here to there?"],
  hierarchies: ["See what contains what", "What sits inside or below this item?"],
  places: ["Find places", "Where does this happen?"],
  dynamics: ["Watch the model", "What changes when the model advances?"],
  parts: ["Compare parts of a whole", "What share of this whole does the part represent?"],
  distributions: ["See the spread", "Where do observations cluster?"],
  separation: ["Tell marks apart", "Can each mark be told apart from its neighbours?"]
}
