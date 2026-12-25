// Offline only. Count completed and skipped work without reproducing free text.
import { readFile } from "node:fs/promises"

const tasks = ["reading", "locks", "correction", "filters", "details", "eviction", "transfer", "delivery"]
const passes = ["phone", "speech", "return"]
const outcomes = ["Independent", "Assisted", "Blocked", "Untested"]
const text = value => typeof value === "string" && value.trim().length > 0

export function summarizeSessions(revision, records) {
  if (!/^[a-f0-9]{40}$/.test(revision) || !records.length) throw Error("Expected a build and at least one session")
  const participants = new Set()
  const seen = new Set()
  const coverage = Object.fromEntries(passes.map(pass => [pass, {
    sessions: 0, timed: 0, confidenceRecorded: 0,
    tasks: Object.fromEntries(tasks.map(id => [id, Object.fromEntries(outcomes.map(outcome => [outcome, 0]))]))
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
    const missing = new Set(tasks)
    if (!Array.isArray(observations)) invalid("needs observations")
    for (const row of observations) {
      if (!missing.delete(row?.task) || !outcomes.includes(row.outcome)) invalid("has an unknown or repeated observation")
      if (row.outcome !== "Untested" && !text(row.notes)) invalid("needs notes for each tested task")
      group.tasks[row.task][row.outcome]++
    }
    if (missing.size) invalid("must include untested tasks")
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
