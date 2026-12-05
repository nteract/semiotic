import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { registeredFamilies } from "./fixtures.mts"

// The tracked copy of what the pinned lab receipt claims. It lets the handbook
// name each theorem without a network read, and lets the standing check notice
// when the receipt and this repository's statement of it have parted.
export type Claim = { module: string; theorems: string[] }
export type Tracked = {
  labCommit: string
  runtimeCommit: string
  runtimeSha256: string
  claims: Record<string, Claim[]>
}

const gitSHA = /^[0-9a-f]{40}$/
export function claimsFromReceipt(receipt: any, labCommit: string): Tracked {
  assert.match(labCommit, gitSHA)
  assert.equal(receipt.version, 2, "Unsupported receipt version")
  assert.match(receipt.runtimeCommit, gitSHA)
  assert.match(receipt.runtimeSha256, /^[0-9a-f]{64}$/)
  const unknown = Object.keys(receipt.claims).filter(
    (family) => !(registeredFamilies as readonly string[]).includes(family)
  )
  assert.deepEqual(unknown, [], "Receipt names an unregistered family")
  const claims: Record<string, Claim[]> = {}
  // Registry order, so a regenerated file differs only where a claim changed.
  for (const family of registeredFamilies) {
    const list = receipt.claims[family]
    if (!list) continue
    claims[family] = list.map((claim: Claim) => ({
      module: claim.module,
      theorems: [...claim.theorems]
    }))
  }
  return {
    labCommit,
    runtimeCommit: receipt.runtimeCommit,
    runtimeSha256: receipt.runtimeSha256,
    claims
  }
}
export function modules(tracked: Tracked) {
  return [
    ...new Set(
      Object.values(tracked.claims).flatMap((list) =>
        list.map((claim) => claim.module)
      )
    )
  ].sort()
}

const lab =
  "https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/"
export function familyTable(tracked: Tracked) {
  const rows = Object.entries(tracked.claims).flatMap(([family, list]) =>
    list.map(
      ({ module, theorems }, i) =>
        "| " +
        [
          i ? "" : "`" + family + "`",
          "[`" + module + "`](" + lab + module + ")",
          theorems.map((name) => "`" + name + "`").join(", ")
        ].join(" | ") +
        " |"
    )
  )
  return [
    "| Family | Proof module | Theorems the receipt names |",
    "| --- | --- | --- |",
    ...rows
  ].join("\n")
}

export function between(page: string, name: string) {
  const [open, close] = ["begin", "end"].map(
    (edge) => "<!-- " + name + ":" + edge + " -->"
  )
  const start = page.indexOf(open)
  const end = page.indexOf(close)
  assert(
    start >= 0 && end > start && page.indexOf(open, start + 1) < 0,
    "Expected one " + name + " block"
  )
  return {
    body: page.slice(start + open.length, end).trim(),
    replace: (body: string) =>
      page.slice(0, start + open.length) + "\n" + body + "\n" + page.slice(end)
  }
}

// The generated block must equal the tracked claims, and every claimed module
// needs exactly one hand-written row saying what its theorems are about.
export function pageErrors(page: string, tracked: Tracked) {
  const errors: string[] = []
  if (between(page, "claims").body !== familyTable(tracked))
    errors.push(
      "family table differs from claims.json; run node graduation/claims.mts --write"
    )
  const stated = [
    ...between(page, "models").body.matchAll(/^\| `([^`|]+\.lean)` \|/gm)
  ].map((match) => match[1])
  const claimed = modules(tracked)
  for (const module of claimed)
    if (stated.filter((name) => name === module).length !== 1)
      errors.push("expected one model statement for " + module)
  for (const module of stated)
    if (!claimed.includes(module))
      errors.push("model statement for a module no receipt claims: " + module)
  return errors
}

const here = fileURLToPath(new URL(".", import.meta.url))
export const trackedPath = join(here, "claims.json")
export const pagePath = join(here, "../contracts/formal-claims.md")
export function readTracked(dir = here): Tracked {
  const declared = JSON.parse(readFileSync(join(dir, "claims.json"), "utf8"))
  assert.deepEqual(Object.keys(declared), ["claims"], "Store runtime and laboratory pins in provenance.json")
  const { claims } = declared
  const {labCommit, runtimeCommit, runtimeSha256} = JSON.parse(readFileSync(join(dir, "provenance.json"), "utf8"))
  return {labCommit, runtimeCommit, runtimeSha256, claims}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const tracked = readTracked()
  let page = readFileSync(pagePath, "utf8")
  if (process.argv[2] === "--write") {
    page = between(page, "claims").replace(familyTable(tracked))
    writeFileSync(pagePath, page)
  }
  const errors = pageErrors(page, tracked)
  if (errors.length) {
    console.error(errors.join("\n"))
    process.exit(1)
  }
  console.log(
    "Verified",
    Object.keys(tracked.claims).length,
    "family claims and",
    modules(tracked).length,
    "model statements in contracts/formal-claims.md"
  )
}
