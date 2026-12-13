// One cell per borrowing/return branch pair. The margins and the two
// operational questions are separate readings of that same table.
export const routes = ["hh", "hr", "rh", "rr"]
export const stacks = ["outH", "outR", "inH", "inR"]
export const clues = ["balance", "home", "counter"]
export const labels = {
  hh: "Hill to Hill", hr: "Hill to River", rh: "River to Hill", rr: "River to River",
  outH: "Hill loans", outR: "River loans", inH: "Hill returns", inR: "River returns",
  net: "Shortfall at Hill", crossing: "Changed branches",
  balance: "Shelf shortfall", home: "Hill to Hill", counter: "All crossings"
}

export function ledger(composeMarks, x = 25) {
  if (!Number.isInteger(x) || x < 5 || x > 45) throw RangeError("Hill to Hill needs 5 to 45 books")
  return bookMarks(composeMarks, [x, 60 - x, 45 - x, x - 5])
}

// The redraw has no access to the original route values. Only the printed
// numbers and the comparison's formulas cross this boundary.
export function redraw(composeMarks, bridge, printed) {
  return bookMarks(composeMarks, recoverRoutes(bridge, printed))
}

export function recoverRoutes(bridge, printed) {
  const amounts = bridge.answers.map(({ terms, divisor }) =>
    terms.reduce((sum, { mark, weight }) => sum + weight * printed[mark], 0) / divisor)
  if (!routes.every((id, i) => bridge.answers[i]?.question === id &&
      Number.isSafeInteger(amounts[i]) && amounts[i] >= 0)) throw Error("Incomplete route reconstruction")
  return amounts
}

function bookMarks(composeMarks, amounts) {
  const definitions = routes.map((id, i) => ({ id, kind: "reading", record: id, value: amounts[i] }))
  for (const [id, a, b] of [
    ["outH", "hh", "hr"], ["outR", "rh", "rr"], ["inH", "hh", "rh"], ["inR", "hr", "rr"],
    ["crossing", "hr", "rh"], ["net", "rh", "hr"]
  ]) definitions.push({ id, kind: id === "net" ? "change" : "sum", subjects: [a, b] })
  for (const [id, subject] of [["balance", "net"], ["home", "hh"], ["counter", "crossing"]])
    definitions.push({ id, kind: "reference", subjects: [subject] })
  return composeMarks(definitions.map(d => ({ ...d, label: labels[d.id] })))
}

export function compareReturns(reader, marks) {
  const compare = (shown, questions, annotations = []) => reader.compareViews({ marks, shown, questions, annotations })
  return {
    forward: compare(stacks, ["net", "crossing"]),
    reverse: compare(routes, stacks),
    choices: Object.fromEntries(clues.map(id => [id, compare(stacks, routes, [id])]))
  }
}
