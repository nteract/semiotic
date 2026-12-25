import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { ArtifactError, loadArtifact, MAX_ARTIFACT_BYTES } from "../packages/snapshot/dist/artifact.js"

const native = resolve(process.argv[2] ?? "target/debug/semiotic4-scatter")
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)))
const schema = read("../contracts/snapshot-artifact.schema.json")
const Ajv2020 = createRequire(import.meta.url)("ajv/dist/2020")
const ajv = new Ajv2020({ strict: true })
const admittedArtifact = ajv.compile(schema)
const admittedRequest = ajv.compile(read("../contracts/snapshot-compile.schema.json"))
const example = read("../examples/snapshot-compile.json")
function run(mode, input) {
  return spawnSync(native, [mode], { input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8", maxBuffer: MAX_ARTIFACT_BYTES + 1024 })
}
function output(request, mode = "compile") {
  const result = run(mode, request)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}
function refused(input, code, mode = "compile") {
  const result = run(mode, input)
  assert.notEqual(result.status, 0)
  assert.equal(result.stdout, "")
  assert.equal(JSON.parse(result.stderr).error, code)
}
const sha = data => "sha256:" + createHash("sha256").update(data).digest("hex")
// Re-signing deliberately isolates structural validity from byte integrity.
function seal(payload) {
  payload.manifest.source.snapshotId = sha("semiotic/native-scatter-v1/all-fields/builtin-fonts-v1\n" + JSON.stringify(payload.semantics))
  return JSON.stringify({artifactId:sha(JSON.stringify(payload)),payload})
}
const rejects = (wire, code) => assert.rejects(loadArtifact(wire),
  e => e instanceof ArtifactError && (!code || e.code === code))

const variants = output(example)
assert.equal(variants, output(example))
assert.ok(admittedRequest(example), ajv.errorsText(admittedRequest.errors))
assert.ok(admittedArtifact(JSON.parse(variants)), ajv.errorsText(admittedArtifact.errors))
const artifact = await loadArtifact(Buffer.from(variants))
// Keep the genuine checked-in compiler output readable on every host. Only
// the original target has the same manifest, preservation claim and artifact ID.
const checkedWire = readFileSync(new URL("../fixtures/compiled-scatter.artifact.json", import.meta.url))
const checked = await loadArtifact(checkedWire)
assert.deepEqual(checked.semantics, artifact.semantics)
assert.deepEqual(checked.variants, artifact.variants)
assert.equal(checked.manifest.producer.compiler, artifact.manifest.producer.compiler)
assert.equal(checked.manifest.producer.engine, artifact.manifest.producer.engine)
assert.equal(checked.manifest.producer.target, "aarch64-macos")
const proof = ["P09/native-point-body/b47cdeaf3/aarch64-apple-darwin"]
assert.deepEqual(checked.manifest.assurance.preservedArtifactGuarantees, proof)
assert.deepEqual(artifact.manifest.assurance.preservedArtifactGuarantees,
  artifact.manifest.producer.target === checked.manifest.producer.target ? proof : [])
if (artifact.manifest.producer.target === checked.manifest.producer.target) assert.equal(checkedWire.toString(), variants)
assert.equal(artifact.manifest.source.snapshotId, "sha256:5b29c149c6fd610a250ca304e5793334fc5983c9ebfb7a875a81d28a6d7b1afc")
assert.equal(artifact.manifest.source.revisionAuthority, "producer-asserted")
assert.deepEqual(artifact.semantics.navigation, [1, 2, 4, 5])
assert.deepEqual(artifact.semantics.omissions, [[3,["y"]]])
assert.deepEqual(artifact.variants.map(v => [v.minWidth,v.plot.width]), [[0,225],[520,480]])
assert.ok(Object.isFrozen(artifact.variants[0].marks[0]))
for (const v of artifact.variants) {
  const body = JSON.parse(output({...example.source,plot:v.plot}, "snapshot-body"))
  assert.deepEqual(v.marks, body.layer.points)
  assert.deepEqual(artifact.semantics.rows, body.semantics.table)
  const dynamic = JSON.parse(output({
    version:3, capacity:5, plot:v.plot, title:example.title, axes:example.axes, seriesLabel:example.seriesLabel,
    commands:[{op:"replace",expectedRevision:0,rows:example.source.rows}]
  }, "scene"))
  assert.deepEqual(v.marks, dynamic.marks)
  const {accessibility,selected,evidence,diagnostics,...drawing} = dynamic.presentation
  assert.deepEqual(v.presentation,drawing)
}
assert.match(output(example,"compile-svg"), /data-source-revision="17"/)
assert.match(output(example,"compile-svg"), /data-source-id="2"/)

const {variants: unused, ...basic} = example
// Live points shrink on small plots. Compiled artifacts pin their glyph in every viewport.
const smallPlot = { width: 120, height: 24 }
for (const request of [
  { ...basic, viewportPolicy: "fixed", source: { ...basic.source, plot: smallPlot } },
  { ...example, variants: [{ minWidth: 0, plot: smallPlot }, example.variants[1]] }
]) {
  const wire = output(request)
  assert.ok(admittedArtifact(JSON.parse(wire)), ajv.errorsText(admittedArtifact.errors))
  const loaded = await loadArtifact(wire)
  assert.equal(loaded.variants[0].presentation.legend.radius, 3)
  assert.match(output(request, "compile-svg"), /<circle data-record-id="[^"]+"[^>]* r="3"/)
}
for (const viewportPolicy of ["fixed","scale"]) {
  const request = {...basic,viewportPolicy}
  const result = await loadArtifact(output(request))
  assert.equal(result.manifest.source.snapshotId, artifact.manifest.source.snapshotId)
  assert.notEqual(result.artifactId, artifact.artifactId)
  assert.deepEqual(result.variants[0].plot,request.source.plot)
}
const escapedPolicy = JSON.stringify({...basic,viewportPolicy:"fixed"}).replace('"fixed"', '"\\u0066ixed"')
assert.equal(output(escapedPolicy), output({...basic,viewportPolicy:"fixed"}))
const spatialWire = output({...example, spatialNavigation:true})
const spatial = JSON.parse(spatialWire)
assert.ok(admittedArtifact(spatial), ajv.errorsText(admittedArtifact.errors))
assert.ok((await loadArtifact(spatialWire)).manifest.capabilities.includes("spatial-navigation/1"))
const malformed = structuredClone(spatial.payload)
malformed.variants[0].axisOrder[0].reverse()
await rejects(seal(malformed), "invalid-artifact")
const maxRows = Array.from({length:50000}, (_, id) => ({id,x:id - 25000,y:id * 2}))
const maxWire = output({...example, source:{...example.source, rows:maxRows}})
const maxArtifact = await loadArtifact(maxWire)
assert.equal(maxArtifact.semantics.rows.length, 50000)
assert.deepEqual(maxArtifact.variants.map(v => v.marks.length), [50000,50000])
for (const transform of [
  p => { p.source.rows[0].x += 1 }, p => { p.title = "Updated" },
  p => { p.source.sourceRevision += 1 }, p => { p.source.plot.width += 1 },
  p => { p.source.rows.reverse() }
]) {
  const request = structuredClone(example)
  transform(request)
  const result = await loadArtifact(output(request))
  assert.notEqual(result.manifest.source.snapshotId, artifact.manifest.source.snapshotId)
  assert.notEqual(result.artifactId, artifact.artifactId)
}
const changedLayout = structuredClone(example)
changedLayout.variants[1].minWidth = 521
const alternate = await loadArtifact(output(changedLayout))
assert.equal(alternate.manifest.source.snapshotId, artifact.manifest.source.snapshotId)
assert.notEqual(alternate.artifactId, artifact.artifactId)
const {cases,plot} = read("../fixtures/scatter-coordinates.json")
for (const {rows,expected} of cases.filter(c => !("error" in c.expected))) {
  const request = {...basic,viewportPolicy:"fixed",source:{version:1,sourceRevision:0,plot,rows}}
  const result = await loadArtifact(output(request))
  assert.deepEqual(result.semantics.omissions,expected.omissions)
  assert.deepEqual(result.semantics.xDomain,expected.xDomain)
  assert.deepEqual(result.semantics.yDomain,expected.yDomain)
}
for (const [invalid,code] of [
  [{...example,source:{...example.source,version:2}}, "unsupportedVersion"],
  [{...example,source:{...example.source,rows:[...example.source.rows,example.source.rows[0]]}}, "duplicateId"],
  [{...example,source:{...example.source,rows:Array(50001).fill({id:1})}}, "tooManyRows"],
  [{...example,resources:[{}]}, "invalidCompileRequest"],
  [{...example,viewportPolicy:"reflow"},"unsupportedViewportPolicy"],
  [{...example,variants:[...example.variants,example.variants[1]]}, "invalidVariants"],
  [{...example,variants:[example.variants[1],example.variants[0]]}, "invalidVariants"],
  [{...example,variants:[example.variants[0],{minWidth:500,plot:{width:4097,height:2}}]}, "viewportOutOfRange"],
  [{...example,source:{...example.source,rows:[["1",2,3]]}}, "invalidInput"],
  [{...example,title:" "}, "invalidLabel"]
]) {
  refused(invalid,code)
  refused(invalid,code,"compile-svg")
}
refused(JSON.stringify(example).replace('"sourceRevision":17','"sourceRevision":0,"sourceRevision":17'),"invalidInput")
refused(JSON.stringify(example).padEnd(4 * 1024 * 1024 + 1),"inputTooLarge")
for (const mutate of [
  p => { p.manifest.capabilities.push("relayout/1") },
  p => { p.manifest.assurance.sourceGuarantees = ["all"] },
  p => { p.manifest.source.sourceRevision++ },
  p => { p.manifest.resources.push({uri:"unsigned"}) },
  p => { p.variants[0].marks[0][0] = 9999 },
  p => { p.variants[0].marks[0][1] = -1 },
  p => { p.variants[1].minWidth = 0 },
  p => { p.semantics.rows[1].id = p.semantics.rows[0].id },
  p => { p.semantics.navigation.reverse() },
  p => { p.semantics.omissions[0][1] = ["x"] },
  p => { p.semantics.xDomain[1]-- },
  p => { p.variants[0].presentation.axes.x.ticks[0].pixel = 10000 },
  p => { p.variants[0].presentation.axes.x.ticks[0].label = "unrelated" },
  p => { p.variants[0].presentation.axes.x.ticks = [] },
  p => { p.manifest.producer.target = "x86_64-linux"; p.manifest.assurance.preservedArtifactGuarantees = proof },
  p => { p.fallback = "<svg/>" },
  p => { p.resume = {source:"unknown"} }
]) {
  const payload = JSON.parse(variants).payload
  mutate(payload)
  await rejects(seal(payload))
}
await rejects(variants.replace("Morning bike trips","Evening bike trips"), "integrity-mismatch")
await rejects(variants.replace('"marks":[','"marks":[],"marks":['),"duplicate-field")
await rejects(variants.replace('"marks":[','"m\\u0061rks":[],"marks":['),"duplicate-field")
await rejects(" ".repeat(MAX_ARTIFACT_BYTES + 1), "artifact-too-large")
await rejects(new Uint8Array([0xff]), "invalid-utf8")
await rejects("[".repeat(40) + "]".repeat(40),"artifact-depth")
await rejects(variants.replace('"minWidth":0','"minWidth":-0'), "noncanonical-number")
const fullArray = "[" + Array(50000).fill("0").join(",") + "]"
await rejects("[" + Array(14).fill(fullArray).join(",") + "]", "artifact-entity-limit")
console.log("Native compiler, source binding, cross-language integrity, variant geometry, schema, and malformed artifact checks passed.")
