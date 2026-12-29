// Offline only. Count completed and skipped work without reproducing free text.
import { readFile } from "node:fs/promises"

const tasks = ["reading", "locks", "correction", "filters", "details", "eviction", "transfer", "delivery"]
const authorTasks = ["install", "defaults", "conversion", "recovery", "removal"]
const extensions = ["vue", "angular", "notebook"]
const passes = ["phone", "speech", "return", "author", ...extensions]
const taskList = pass => extensions.includes(pass) ? ["routes", "stacks", "attribution"] :
  pass === "author" ? authorTasks : tasks
const scored = pass => taskList(pass) === tasks
const scores = ["Correct", "Incorrect", "No answer", "Unscored"]
const outcomes = ["Independent", "Assisted", "Blocked", "Untested"]
const text = value => typeof value === "string" && value.trim().length > 0

export function summarizeSessions(revision, records) {
  if (!/^[a-f0-9]{40}$/.test(revision) || !records.length) throw Error("Expected a build and at least one session")
  const participants = new Set()
  const seen = new Set()
  const coverage = Object.fromEntries(passes.map(pass => [pass, {
    sessions: 0, timed: 0, confidenceRecorded: 0,
    ...(scored(pass) && { firstAnswers: Object.fromEntries(scores.map(s => [s, 0])) }),
    ...(pass === "phone" && { measuredPeaks: 0 }),
    ...(pass === "return" && { pairedWithInterval: 0, unaidedRecall: { Correct: 0, Incorrect: 0, "No answer": 0 } }),
    tasks: Object.fromEntries(taskList(pass).map(id => [id, Object.fromEntries(outcomes.map(outcome => [outcome, 0]))]))
  }]))
  for (const [index, record] of records.entries()) {
    const invalid = reason => { throw Error("Session " + (index + 1) + " " + reason) }
    const { code, pass, build, setup, seconds, confidence, observations } = record ?? {}
    if (typeof code !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(code) || !passes.includes(pass) || !text(setup))
      invalid("needs an anonymous code, pass and setup")
    if (!text(build) || build.trim().split(/\s+/)[0] !== revision) invalid("does not match BUILD.txt")
    const key = code + "/" + pass
    if (seen.has(key)) invalid("duplicates an earlier code and pass")
    seen.add(key)
    participants.add(code)
    if (seconds !== null && (!Number.isFinite(seconds) || seconds < 0)) invalid("has an invalid duration")
    if (confidence !== null && (!Number.isInteger(confidence) || confidence < 1 || confidence > 5))
      invalid("has invalid confidence")
    const group = coverage[pass]
    group.sessions++
    if (seconds !== null) group.timed++
    if (confidence !== null) group.confidenceRecorded++
    const { accuracy = "Unscored", minutes, peakMiB, method } = record
    if (!scored(pass)) {
      if (record.accuracy !== undefined || seconds !== null || confidence !== null) invalid("mixes author and reader data")
    } else {
      if (!scores.includes(accuracy)) invalid("needs a valid first-answer assessment")
      group.firstAnswers[accuracy]++
    }
    if (minutes !== undefined && (pass !== "return" || !Number.isFinite(minutes) || minutes <= 0))
      invalid("needs a positive return interval")
    if (record.beforeReopening !== undefined && (pass !== "return" || typeof record.beforeReopening !== "boolean"))
      invalid("has an invalid recall observation")
    if (peakMiB !== undefined || method !== undefined) {
      if (pass !== "phone" || !Number.isFinite(peakMiB) || peakMiB <= 0 || !text(method))
        invalid("needs a device peak and measurement method")
      group.measuredPeaks++
    }
    const missing = new Set(taskList(pass))
    if (!Array.isArray(observations)) invalid("needs observations")
    for (const row of observations) {
      if (!missing.delete(row?.task) || !outcomes.includes(row.outcome)) invalid("has an unknown or repeated observation")
      if (row.outcome !== "Untested" && !text(row.notes)) invalid("needs notes for each tested task")
      if (row.task === "reading" && row.outcome === "Untested" && accuracy !== "Unscored")
        invalid("cannot score an untested reading")
      group.tasks[row.task][row.outcome]++
    }
    if (missing.size) invalid("must include untested tasks")
  }
  const reading = record => record.observations.find(row => row.task === "reading").outcome
  for (const visit of records) {
    const { pass, code, minutes, beforeReopening, accuracy, savedAt } = visit
    if (pass !== "return" || minutes === undefined || !(seen.has(code + "/phone") || seen.has(code + "/speech"))) continue
    coverage.return.pairedWithInterval++
    // A matching code can also be a skipped exercise or an assisted reread.
    const recall = coverage.return.unaidedRecall
    if (beforeReopening && reading(visit) === "Independent" && Object.hasOwn(recall, accuracy) &&
        records.some(first => first.code === code && (first.pass === "phone" || first.pass === "speech") &&
          reading(first) !== "Untested" && Object.hasOwn(recall, first.accuracy) &&
          Date.parse(first.savedAt) < Date.parse(savedAt))) recall[accuracy]++
  }
  return { revision, participants: participants.size, sessions: records.length, coverage }
}

if (import.meta.main) {
  try {
    const revision = (await readFile(new URL("./BUILD.txt", import.meta.url), "utf8")).trim()
    const records = []
    for (const path of process.argv.slice(2)) {
      try { records.push(JSON.parse(await readFile(path, "utf8"))) }
      catch { throw Error("Cannot read session " + (records.length + 1)) }
    }
    console.log(JSON.stringify(summarizeSessions(revision, records), null, 2))
  } catch (error) {
    console.error(error.code ? "Cannot read BUILD.txt" : error.message)
    process.exitCode = 1
  }
}
