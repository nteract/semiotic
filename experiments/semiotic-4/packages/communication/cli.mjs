#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { isAbsolute } from "node:path"
import { explainTotalChange } from "./total-change.mjs"
import { answerChart, observeChartAnswer } from "./answer.mjs"
import { chartCapabilities, frameCapabilities, intentCapabilities, describeFrameReadings } from "./capabilities.mjs"
import { suggestChartViews, translateChart } from "./interop.mjs"
import { bindExternalFinding } from "./conversation.mjs"

const [command] = process.argv.slice(2)
const maxBytes = 8 * 1024 * 1024
async function stdin() {
  const chunks = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    if (size > maxBytes) throw RangeError("Communication request exceeds 8 MiB")
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}
function native(variable, name) {
  const binary = process.env[variable]
  if (!binary || !isAbsolute(binary)) throw Error(`Set ${variable} to the absolute path of ${name}`)
  return binary
}
async function run() {
  if (command === "capabilities") return { charts: chartCapabilities(), frames: frameCapabilities(), intent: intentCapabilities() }
  if (!["answer", "change", "convert", "suggest", "recommend", "frames", "finding"].includes(command))
    throw Error("Use capabilities, answer, change, convert, suggest, recommend, frames or finding. Supply one JSON request on stdin.")
  const input = await stdin()
  // The recommender is the engine's. This command passes the request to it unchanged.
  if (command === "recommend") {
    try {
      return JSON.parse(execFileSync(native("SEMIOTIC_INTENT_BINARY", "semiotic4-intent"), ["recommend"],
        { input: JSON.stringify(input), encoding: "utf8", maxBuffer: maxBytes, timeout: 10000, stdio: ["pipe", "pipe", "pipe"] }))
    } catch (error) {
      let refusal
      try { refusal = JSON.parse(error.stderr).error } catch { throw error }
      throw refusal ? Error(refusal) : error
    }
  }
  if (command === "change") return explainTotalChange(input)
  if (command === "convert") return translateChart(input)
  if (command === "suggest") return suggestChartViews(input)
  if (command === "frames") return describeFrameReadings(input)
  if (command === "finding") return bindExternalFinding(input.scene, input.sourceId, input.finding)
  if (Object.hasOwn(input, "scene") === Object.hasOwn(input, "nativeSource")) throw Error("Supply either scene or nativeSource")
  if (Object.hasOwn(input, "scene")) return answerChart(input.scene, input.request)
  const scatter = [1, 3].includes(input.nativeSource?.version) && !Object.hasOwn(input.nativeSource, "chart")
  const binary = typeof input.nativeSource?.kind === "string" ? native("SEMIOTIC_NETWORK_BINARY", "semiotic4-network")
    : scatter ? native("SEMIOTIC_SCATTER_BINARY", "semiotic4-scatter")
    : native("SEMIOTIC_STATIC_BINARY", "semiotic4-static")
  const source = JSON.stringify(input.nativeSource)
  // Every page is compiled from the same captured input bytes in this invocation.
  const owner = { state: () => ({ generation: 0 }), semanticScene(offset, limit) {
    return JSON.parse(execFileSync(binary, ["semantics", String(offset), String(limit)],
      { input: source, encoding: "utf8", maxBuffer: maxBytes, timeout: 10000 }))
  } }
  return observeChartAnswer(owner, input.request)
}
try { console.log(JSON.stringify(await run())) }
catch (error) { process.stderr.write(error.message + "\n"); process.exitCode = 1 }
