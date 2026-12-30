import { expect, it } from "vitest"
import { assignment, modes, skills, unsure } from "../../../experiments/semiotic-4/examples/reader-study.mjs"
import { scoreSession, scoreSessions } from "../../../experiments/semiotic-4/scripts/score-reader-study.mjs"

function fill(study, slot, visit = "first") {
  const { tasks, ...info } = assignment(study, slot, visit)
  const answers = tasks.map(({ id, choices, playback }) => ({
    id, answer: choices[0], confidence: 4, ms: 3600, ...(playback && { playedMs: 1000, paused: false })
  }))
  return { ...info, skill: skills[0], mode: modes[1], reduced: false, answers }
}

it("balances both versions and playback orders within every motion family", () => {
  const cases = new Map()
  for (let i = 0; i < 24; i++) {
    const { scores } = scoreSession(fill("motion", i))
    expect(new Set(scores.map(s => s.id)).size).toBe(6)
    for (const [n, row] of scores.entries()) {
      const cell = [row.id, row.playback, n].join("/")
      cases.set(cell, (cases.get(cell) ?? 0) + 1)
    }
  }
  expect(cases.size).toBe(72)
  expect([...cases.values()].every(n => n === 2)).toBe(true)
  const still = fill("motion", 0)
  still.answers[0].answer = "10–19"
  still.answers[3].answer = "10–19"
  const pairs = scoreSessions([still]).pairs
  expect(pairs.map(p => p.transition)).toEqual(["lost", "gained", "gained"])
  still.answers[3].paused = true
  still.answers[4].playedMs = still.answers[4].ms = 7000
  expect(scoreSessions([still]).pairs.filter(p => p.transition === "outside playback")).toHaveLength(2)
})

it("keeps transfer, voluntary participation and confident misuse separate", () => {
  const first = fill("teaching", 0), later = fill("teaching", 0, "return")
  first.answers[3] = { id: "extra", skipped: true }
  later.answers[2].answer = unsure
  expect(scoreSessions([first]).pairs).toEqual([])
  const { sessions, pairs } = scoreSessions([first, later])
  expect(sessions[0].scores[2].confidentMisuse).toBe(true)
  expect(sessions[1].scores[2].confidentMisuse).toBe(false)
  expect(pairs.map(p => p.item)).toEqual(["route", "table", "misuse"])
  expect(pairs.at(-1).transition).toBe("gained")
  for (const study of ["findings", "teaching"]) for (let slot = 0; slot < 6; slot++) {
    const { tasks } = assignment(study, slot, "return")
    expect(tasks.every(t => !t.cues && !t.arm)).toBe(true)
    expect(tasks).not.toEqual(assignment(study, slot, "first").tasks)
    expect(scoreSession(fill(study, slot)).scores).toHaveLength(4)
  }
})

it("rejects duplicate sessions, wrong conditions, bad timing, unknown answers and silent omissions", () => {
  const session = fill("motion", 1)
  expect(() => scoreSessions([session, session])).toThrow()
  for (const edit of [s => s.answers.pop(), s => s.arm = "still-first", s => s.version++,
    s => s.answers[0].id = "other", s => s.answers[0].answer = "Other", s => s.answers[0].playedMs = 99999,
    s => s.answers[0].confidence = 0, s => s.answers[0].ms = NaN, s => s.answers[0] = { id: s.answers[0].id, skipped: true }]) {
    const copy = structuredClone(session)
    edit(copy)
    expect(() => scoreSession(copy)).toThrow()
  }
})
