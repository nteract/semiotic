import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { summarizeSessions } from "../scripts/summarize-regional.mjs"

const revision = "b".repeat(40)
function session(pass: string) {
  return { code: "visitor-1", pass, build: revision + " private-url", setup: "private-device",
    seconds: 0, confidence: null, followUp: "private-remark",
    observations: ["reading", "locks", "correction", "filters", "details", "eviction", "transfer", "delivery"]
      .map((task, i) => ({ task, outcome: ["Independent", "Assisted", "Blocked"][i] ?? "Untested",
        notes: i < 3 ? "private-notes" : "" })) }
}

test("separates passes and leaves skipped tasks and unmeasured answers visible", () => {
  const stats = summarizeSessions(revision, [session("phone"), session("speech"),
    { ...session("phone"), code: "visitor-2", seconds: null, confidence: 2 }])
  assert.equal(stats.participants, 2)
  assert.equal(stats.sessions, 3)
  assert.equal(stats.coverage.phone.sessions, 2)
  assert.equal(stats.coverage.phone.timed, 1)
  assert.equal(stats.coverage.phone.confidenceRecorded, 1)
  assert.equal(stats.coverage.phone.tasks.reading.Independent, 2)
  assert.equal(stats.coverage.speech.tasks.locks.Assisted, 1)
  assert.equal(stats.coverage.speech.tasks.correction.Blocked, 1)
  assert.equal(stats.coverage.speech.tasks.delivery.Untested, 1)
  assert.equal(stats.coverage.return.sessions, 0)
  assert.doesNotMatch(JSON.stringify(stats), /private|visitor/)
})

test("rejects duplicates, other builds and incomplete task sets", () => {
  const valid = session("phone")
  assert.throws(() => summarizeSessions(revision, [valid, valid]), /duplicates/)
  for (const change of [{ build: revision + "1" }, { code: null }, { pass: "test" }, { seconds: -1 },
    { confidence: 0 }, { observations: valid.observations.slice(1) },
    { observations: valid.observations.concat(valid.observations) }]) {
    assert.throws(() => summarizeSessions(revision, [{ ...valid, ...change }]), /Session 1/)
  }
  valid.observations[0].notes = " "
  assert.throws(() => summarizeSessions(revision, [valid]), /needs notes/)
})

test("only a scored, unaided answer before reopening after an earlier reading counts as recall", () => {
  const first = { ...session("speech"), accuracy: "Incorrect", savedAt: "2026-12-22T10:00:00Z" }
  const later = { ...session("return"), minutes: 1440, beforeReopening: true,
    accuracy: "Correct", savedAt: "2026-12-23T10:00:00Z" }
  const recall = (records: object[]) => summarizeSessions(revision, records).coverage.return.unaidedRecall
  assert.deepEqual(recall([later, first]), { Correct: 1, Incorrect: 0, "No answer": 0 })
  for (const change of [{ beforeReopening: false }, { beforeReopening: undefined }, { savedAt: first.savedAt },
    { savedAt: undefined }, { minutes: undefined }, { code: "different" }, { accuracy: "Unscored" }]) {
    assert.equal(recall([first, { ...later, ...change }])!.Correct, 0)
  }
  assert.equal(recall([{ ...first, accuracy: "Unscored" }, later])!.Correct, 0)
  assert.throws(() => recall([{ ...later, beforeReopening: "false" }]), /invalid recall/)
  later.observations[0].outcome = "Assisted"
  assert.equal(recall([first, later])!.Correct, 0)
})

test("the standalone command reads its own build file and does not echo malformed notes", () => {
  const dir = mkdtempSync(join(tmpdir(), "observer-"))
  try {
    const cli = join(dir, "summarize-regional.mjs")
    const record = join(dir, "private-name.json")
    copyFileSync(new URL("../scripts/summarize-regional.mjs", import.meta.url), cli)
    writeFileSync(join(dir, "BUILD.txt"), revision + "\n")
    writeFileSync(record, JSON.stringify(session("return")))
    const output = JSON.parse(execFileSync(process.execPath, [cli, record], { encoding: "utf8" }))
    assert.equal(output.coverage.return.sessions, 1)
    writeFileSync(record, "{private-notes")
    const bad = spawnSync(process.execPath, [cli, record], { encoding: "utf8" })
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, "")
    assert.equal(bad.stderr.trim(), "Cannot read session 1")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("counts accuracy, paired visits, measured peaks and author tasks without exposing notes", () => {
  const author = { ...session("author"), seconds: null,
    observations: ["install", "defaults", "conversion", "recovery", "removal"].map(task =>
      ({ task, outcome: "Blocked", notes: "private reason" })) }
  const phone = { ...session("phone"), accuracy: "Incorrect", peakMiB: 321, method: "private profile" }
  const later = { ...session("return"), minutes: 130, accuracy: "Correct" }
  const { coverage } = summarizeSessions(revision, [later, author, phone])
  assert.equal(coverage.return.pairedWithInterval, 1)
  assert.equal(coverage.return.firstAnswers!.Correct, 1)
  assert.equal(coverage.phone.firstAnswers!.Incorrect, 1)
  assert.equal(coverage.phone.measuredPeaks, 1)
  assert.equal(coverage.author.tasks.conversion.Blocked, 1)
  assert.doesNotMatch(JSON.stringify(coverage), /private|321|130|visitor/)
  assert.equal(summarizeSessions(revision, [later, author]).coverage.return.pairedWithInterval, 0)
  for (const record of [{ ...later, minutes: 0 }, { ...phone, method: " " }, { ...phone, peakMiB: -1 },
    { ...phone, accuracy: "right" }, { ...author, accuracy: "Correct" }, session("author")])
    assert.throws(() => summarizeSessions(revision, [record]), /Session 1/)
})
