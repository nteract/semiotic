// Facilitator only. Exclude names, notes and arbitrary response text.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { assignment, modes, skills, unsure } from "../examples/reader-study.mjs"

const key = {
  first: { jump: "3–4", pending: "6", forecast: "7", final: unsure,
    route: "Bay", table: "Bay", misuse: unsure, extra: "Equal" },
  return: { jump: "4–5", pending: "7", forecast: "8", final: unsure,
    route: "Hill", table: "Lake", misuse: unsure, extra: "Clay" },
  motion: { "watermark-A": "10–19", "watermark-B": "0–9", "crucible-A": "Unchanged stock",
    "crucible-B": "Loss", "distribution-A": "40–59", "distribution-B": "20–39" }
}
export function scoreSession(session) {
  const { study, slot, visit, version, arm, skill, mode, reduced, answers } = session
  const plan = assignment(study, slot, visit)
  assert(version === plan.version && arm === plan.arm, "Wrong version or arm")
  assert(skills.includes(skill) && modes.includes(mode) && typeof reduced === "boolean")
  assert(Array.isArray(answers) && answers.length === plan.tasks.length)
  const scores = plan.tasks.map((task, i) => {
    const { id, answer, confidence, ms, playedMs, paused, skipped } = answers[i]
    assert.equal(id, task.id)
    if (skipped !== undefined) {
      assert(skipped === true && task.optional && Object.keys(answers[i]).length === 2)
      return { id, skipped: true }
    }
    assert([...task.choices, unsure].includes(answer))
    assert(Number.isInteger(confidence) && confidence >= 1 && confidence <= 5)
    assert(Number.isSafeInteger(ms) && ms >= 0)
    if (task.playback) assert(typeof paused === "boolean" && Number.isSafeInteger(playedMs) && playedMs >= 0 && playedMs <= ms)
    else assert(playedMs === undefined && paused === undefined)
    const expected = key[task.family ? "motion" : visit][id]
    assert([...task.choices, unsure].includes(expected))
    const correct = answer === expected
    return { id, answer, correct, ms, confidence, abstained: answer === unsure,
      unsupported: expected === unsure && !correct, confidentMisuse: expected === unsure && !correct && confidence >= 4,
      ...(task.family && { family: task.family, playback: task.playback }),
      ...(task.playback && { playedMs, paused, duringMotion: !paused && playedMs > 0 && playedMs % 8000 < 6000 }) }
  })
  return { study, slot, arm, visit, skill, mode, reduced, scores }
}

export function scoreSessions(input) {
  const sessions = input.map(scoreSession)
  const seen = new Set(), pairs = []
  for (const session of sessions) {
    const { study, slot, visit, scores } = session
    const id = [study, slot, visit].join("/")
    assert(!seen.has(id), "Duplicate session")
    seen.add(id)
    if (visit === "return") continue
    const motion = study === "motion"
    const later = motion ? session : sessions.find(s => s.study === study && s.slot === slot && s.visit === "return")
    if (!later) continue
    for (const before of scores.filter(s => !s.playback && !s.skipped)) {
      const after = later.scores.find(s => motion ? s.family === before.family && s.playback : s.id === before.id)
      if (after.skipped) continue
      const comparable = !motion || after.duringMotion && after.playedMs > 0
      const transition = !comparable ? "outside playback" : before.correct === after.correct ?
        before.correct ? "retained" : "both missed" : after.correct ? "gained" : "lost"
      pairs.push({ study, slot, item: before.family ?? before.id, transition })
    }
  }
  return { sessions, pairs }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert(process.argv.length > 2, "Supply one or more private session files")
  const sessions = await Promise.all(process.argv.slice(2).map(async file => JSON.parse(await readFile(file, "utf8"))))
  console.log(JSON.stringify(scoreSessions(sessions), null, 2))
}
