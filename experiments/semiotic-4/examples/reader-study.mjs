// The assignment number identifies a randomized slot in the facilitator's
// schedule. No persistent browser identifiers or participant names.
export const unsure = "Cannot tell from this evidence"
export const skills = ["New to these charts", "Some practice", "Frequent reader"]
export const modes = ["Pointer", "Keyboard", "Screen reader", "Touch", "Mixed"]
export const studies = ["findings", "teaching", "motion"]
export const version = 1
export const lessonMs = 30000

function findings(later, cues, reverse) {
  const values = later ? [40, 32, 38, 29, 65, 69, 75, 77] : [25, 40, 32, 62, 55, 68, 79, 82]
  const end = later ? 6 : 5
  const common = { values, end, cues, title: later ? "Daily parcels" : "Daily orders" }
  const tasks = [
    { ...common, id: "jump", prompt: "Between which consecutive days did final counts rise the most?",
      choices: Array.from({ length: end - 1 }, (_, i) => (i + 1) + "–" + (i + 2)) },
    { ...common, id: "pending", prompt: "Which day is still being counted?", choices: ["4", "5", "6", "7", "8"] },
    { ...common, id: "forecast", prompt: "Which is the first projected day?", choices: ["5", "6", "7", "8"] },
    { ...common, id: "final", prompt: "What was the final count on day 8?", choices: [values[7], values[6], values[end - 1]].map(String) }
  ]
  return reverse ? tasks.reverse() : tasks
}

function freight(labels, amounts) {
  const [a, b, c, d] = labels
  return [[a, c], [a, d], [b, c], [b, d]].map(([source, target], i) =>
    ({ id: "route-" + i, source, target, value: amounts[i] }))
}

export const lesson = freight(["Cedar", "Pine", "East", "West"], [11, 2, 4, 9])
function teaching(later, reverse) {
  const [a, b, c, d] = later ? ["Clay", "Sand", "Hill", "Lake"] : ["Oak", "Elm", "Park", "Bay"]
  const labels = [a, b, c, d]
  const choices = [c, d, "Equal"]
  const flow = freight(labels, later ? [12, 3, 4, 9] : [4, 9, 11, 2])
  const paper = freight(labels, later ? [6, 4, 7, 10] : [3, 10, 5, 12])
  const decision = { id: "route", flow, prompt: "Which destination receives more from " + a + "?", choices }
  const transfer = { id: "table", paper, prompt: "Which destination receives more from both origins together?", choices }
  return [
    ...(reverse ? [transfer, decision] : [decision, transfer]),
    { id: "misuse", flow, prompt: "From " + b + ", which destination received the first crate shipped?", choices: [c, d, "Simultaneous"] },
    { id: "extra", optional: true, flow, prompt: "Which origin ships more in total?", choices: [a, b, "Equal"] }
  ]
}

function motion(family, alternate, playback) {
  const common = { id: family + (alternate ? "-B" : "-A"), family, playback }
  if (family === "watermark") {
    const times = alternate ? [4, 12, 6, 3, 11, 8, 24] : [12, 4, 16, 9, 21, 10, 19]
    const data = times.map((time, i) => ({ id: "pulse-" + (i + 1), time, watermarkAtArrival: [0, 2, 5, 10, 14, 19, 20][i] }))
    return { ...common, source: { chart: "EventDropChart", spec: { width: 10, data } },
      prompt: "Including late events, which window has more arrivals?", choices: ["0–9", "10–19", "Equal"] }
  }
  if (family === "crucible") {
    const data = [{ id: "Copper", amount: 9 }, { id: "Tin", amount: 4 }, { id: "Stock", amount: 3 }]
    const combines = [{ product: "Bronze", sources: ["Copper", "Tin"], loss: alternate ? 5 : 1 }]
    return { ...common, source: { chart: "CrucibleChart", spec: { data, combines } },
      prompt: "Which is larger after the pour?", choices: ["Loss", "Unchanged stock", "Equal"] }
  }
  const values = alternate ? [41, 22, 31, 27, 67, 52, 23, 80] : [38, 42, 91, 55, 36, 48, 41, 65]
  const data = values.map((value, i) => ({ id: "lot-" + (i + 1), value }))
  return { ...common, source: { chart: "GaltonBoardChart", spec: { data, extent: [0, 100], bins: 5 } },
    prompt: "Which interval contains more measurements?", choices: ["20–39", "40–59", "Equal"] }
}

export function assignment(study, slot, visit) {
  if (!studies.includes(study) || !Number.isSafeInteger(slot) || slot < 0 || slot > 999999 ||
      !["first", "return"].includes(visit) || (study === "motion" && visit === "return"))
    throw Error("Check the study, slot and visit on the invitation.")
  const later = visit === "return"
  let arm, tasks
  if (study === "findings") {
    arm = slot % 2 ? "cues" : "plain"
    tasks = findings(later, !later && arm === "cues", Boolean((slot >> 1) % 2))
  } else if (study === "teaching") {
    arm = ["analogy", "direct", "linked"][slot % 3]
    tasks = teaching(later, Boolean(Math.floor(slot / 3) % 2))
  } else {
    arm = slot % 2 ? "play-first" : "still-first"
    const order = ["watermark", "crucible", "distribution"]
    const offset = Math.floor(slot / 4) % 3
    const round = order.slice(offset).concat(order.slice(0, offset))
    if (Math.floor(slot / 12) % 2) round.reverse()
    tasks = [0, 1].flatMap(i => round.map(family =>
      motion(family, Boolean(((slot >> 1) + i) % 2), Boolean((slot + i) % 2))))
  }
  return { version, study, slot, visit, arm, tasks }
}
