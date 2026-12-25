// One independent first attempt per job against an already running local llama.cpp server.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { ledgerSuite, scoreLedgers } from "./lib/v4-ledger-eval.mjs"

const [fixtures, destination, port, modelId, clientVersion] = process.argv.slice(2)
assert.ok(fixtures && destination && /^\d+$/.test(port) && Number(port) > 0 && Number(port) <= 65535 &&
  modelId && clientVersion, "Expected <prepared directory> <new directory> <port> <model ID> <client version>")
const { sha256, ...queue } = JSON.parse(await readFile(join(fixtures, "jobs.json"), "utf8"))
const suite = ledgerSuite()
assert.deepEqual(queue, suite.queue, "Use the current ledger jobs without edits")
const images = new Map()
for (const name of new Set(queue.jobs.flatMap(job => job.images ?? []))) {
  const bytes = await readFile(join(fixtures, name))
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256[name], name)
  images.set(name, "data:image/png;base64," + bytes.toString("base64"))
}
const output = {
  metadata: { modelId, clientVersion, fixtureRevision: queue.fixtureRevision, date: new Date().toISOString().slice(0, 10),
    sha256, temperature: 0, seed: 42, maxTokens: 1024 },
  responses: []
}
const schema = {
  type: "object", required: ["answer", "citations"], additionalProperties: false,
  properties: {
    answer: { anyOf: [{ type: "number" }, { type: "string", minLength: 1, maxLength: 64 }, { type: "null" }] },
    citations: { type: "array", maxItems: 8, items: { type: "string", minLength: 1, maxLength: 64 } }
  }
}
await mkdir(destination)
for (const job of queue.jobs) {
  const content = [{ type: "text", text: queue.instruction + "\n" + job.prompt }]
  for (const name of job.images ?? []) content.push({ type: "image_url", image_url: { url: images.get(name) } })
  if (job.grounding) content.push({ type: "text", text: JSON.stringify(job.grounding) })
  const start = performance.now()
  const response = await fetch("http://127.0.0.1:" + port + "/v1/chat/completions", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(120000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelId, messages: [{ role: "user", content }], temperature: 0, seed: 42,
      cache_prompt: false, max_tokens: output.metadata.maxTokens,
      response_format: { type: "json_schema", json_schema: { name: "reading", strict: true, schema } }
    })
  })
  const raw = await response.text()
  await writeFile(join(destination, "attempt-" + output.responses.length + ".json"), raw)
  assert.ok(response.ok, raw)
  const { choices, usage } = JSON.parse(raw)
  assert.equal(choices[0].finish_reason, "stop", raw)
  output.responses.push({ fixtureId: job.fixtureId, condition: job.condition,
    attempts: [JSON.parse(choices[0].message.content)], milliseconds: Math.round(performance.now() - start), usage })
}
await writeFile(join(destination, "responses.json"), JSON.stringify(output, null, 2) + "\n")
const report = scoreLedgers(output, suite)
await writeFile(join(destination, "report.json"), JSON.stringify(report, null, 2) + "\n")
console.log("Scored", report.results.length, "first attempts")
