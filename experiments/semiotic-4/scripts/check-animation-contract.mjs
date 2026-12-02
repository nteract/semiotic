import assert from "node:assert/strict"
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { execFileSync, spawnSync } from "node:child_process"
import { attachAnimation } from "../packages/animation/dist/animation.js"
import { createNetworkChart, createPhysicsChart, createCountChart } from "../packages/layout-feed/index.mjs"
import { createTimeChart } from "../packages/layout-feed/time.mjs"
const read = file => JSON.parse(readFileSync(file))
const wasm = file => WebAssembly.compile(readFileSync(file))
const motion = await wasm("packages/animation/dist/semiotic_motion.wasm")
const require = createRequire(import.meta.url)
const schema = read("contracts/animation.schema.json")
const validate = new (require("ajv/dist/2020"))({strictRequired:false}).compile(schema)
const native = process.argv[2] ?? "target/release/motion-trace"
if (process.argv[3]) {
  const consumer = mkdtempSync(resolve(tmpdir(),"semiotic-animation-consumer-"))
  try {
    const pkg = resolve(consumer,"node_modules/@semiotic-experiment/animation")
    mkdirSync(pkg,{recursive:true})
    execFileSync("tar",["-xzf",resolve(process.argv[3]),"-C",pkg,"--strip-components=1"])
    const load = createRequire(resolve(consumer,"app.mjs"))
    const name = "@semiotic-experiment/animation"
    const entry = load.resolve(name + "/schema")
    assert.deepEqual(read(entry),schema)
    const app = resolve(consumer,"app.mjs")
    writeFileSync(app,'export { attachAnimation } from "@semiotic-experiment/animation"\n')
    const api = await import(pathToFileURL(app))
    const owned = api.attachAnimation(null,{changes:true},{source:await wasm(load.resolve(name+"/engine.wasm")),paint(){}})
    owned.commit([{id:"one",x:2,y:3}])
    await owned.ready
    owned.commit([{id:"one",x:8,y:3}])
    assert.equal(owned.current.changes.updated,1)
    owned.dispose()
  } finally { rmSync(consumer,{force:true,recursive:true}) }
}
const valid = [...schema.examples, {}, {flow:{byValue:"rate", rate:1}}, {age:{curve:"step",basis:"rank"}},
  {highlight:{when:"attention",warningAbove:-1,criticalAbove:3}}, {trail:{by:"series"}}, {flow:{colors:{west:"#aabbcc"},colorBy:"source",maxPerPath:4,opacity:.6}}, {texture:{periodMs:1800,amount:0}}]
const invalid = [null, [], "auto", {duration:500}, {changes:{}}, {flow:{speed:-1}},
  {flow:{rate:2,spacing:2}}, {flow:{rate:null}}, {trail:{length:65}},
  {highlight:{color:"url(example)"}}, {texture:{periodMs:10}}, {texture:{when:"forecast"}}, {flow:{maxPerPath:33}}, {flow:{colors:{east:"blue"}}},
  {dataState:{a:"stale"}}, {dataState:{"":"pending"}}, {dataState:null}, {transition:{durationMs:-1}},
  {highlight:{warningAbove:2}}, {highlight:{when:"attention",criticalAbove:null}}]
valid.push(
  {age:{basis:"rank",curve:"exponential",halfLifeRows:2.5}},
  {age:{basis:"rank",curve:"step",stepAfterRows:0}},
  {stale:{graded:{}}},
  {stale:{afterMs:100,graded:{agingAt:0,staleAt:1,expiredAt:1,staleOpacity:0.75}}}
)
invalid.push(
  {age:{halfLifeRows:1}}, {age:{basis:"rank",curve:"step",halfLifeRows:2}},
  {age:{basis:"rank",curve:"exponential",halfLifeRows:0}},
  {age:{basis:"rank",curve:"exponential",halfLifeRows:null}},
  {age:{basis:"time",curve:"step",stepAfterRows:2}},
  {age:{basis:"rank",curve:"step",stepAfterRows:1.5}},
  {stale:{graded:[]}}, {stale:{graded:{unknown:1}}}, {stale:{graded:{agingAt:-1}}},
  {stale:{graded:{staleAt:"3"}}}, {stale:{graded:{staleOpacity:null}}},
  {stale:{graded:{agingOpacity:1.1}}}
)
// JSON Schema validates individual fields. Numeric relationships require the native validator.
const invalidRelationships = [
  {stale:{graded:{agingAt:2,staleAt:1}}},
  {stale:{graded:{agingOpacity:0.2,staleOpacity:0.3}}},
  {stale:{afterMs:86400000,graded:{expiredAt:25}}}
]
for (const spec of [...valid,...invalid,...invalidRelationships]) {
  const ok = valid.includes(spec)
  assert.equal(validate(spec), ok || invalidRelationships.includes(spec), JSON.stringify(spec))
  const r = spawnSync(native, {input:JSON.stringify([{op:"open",animation:spec,now:0,marks:[]}]),encoding:"utf8"})
  assert.equal(r.status === 0, ok, JSON.stringify({spec,stderr:r.stderr}))
  const chart = attachAnimation(null,spec,{source:motion,paint() {}})
  if (ok) await chart.ready
  else await assert.rejects(chart.ready)
  chart.dispose()
}
function replayOnBothTargets(commands) {
  const input = JSON.stringify(commands)
  const frames = JSON.parse(execFileSync(native, [], {input}))
  const portable = JSON.parse(execFileSync(process.execPath, [
    "verification/animation/wasm-trace.mjs", "packages/animation/dist/semiotic_motion.wasm"
  ], {input}))
  // libc and WebAssembly may differ in the last bit of a fractional power.
  for (const [i,frame] of frames.entries()) {
    assert.equal(portable[i].marks.length,frame.marks.length)
    for (const [j,mark] of frame.marks.entries()) {
      assert.ok(Math.abs(portable[i].marks[j].opacity - mark.opacity) < 1e-12)
      portable[i].marks[j].opacity = mark.opacity
    }
  }
  assert.deepEqual(portable, frames)
  return frames
}
const observations = Array.from({length:5}, (_,i) => ({id:String(i),x:i,y:0}))
for (const reduced of [false,true]) {
  const cuts = {agingAt:0.5,staleAt:2,expiredAt:4,agingOpacity:0.9,staleOpacity:0.6,expiredOpacity:0.2}
  const samples = replayOnBothTargets([
    {op:"open",now:0,animation:{age:{basis:"rank",curve:"exponential",halfLifeRows:2,minOpacity:0.2},stale:{afterMs:10,graded:cuts}},reduced,marks:observations},
    ...[5,19,20,40].map(now => ({op:"sample",now}))
  ])
  assert.deepEqual(samples.map(s=>[s.status,s.opacity,s.nextMs]),[
    ["fresh",1,5],["aging",0.9,15],["aging",0.9,1],["stale",0.6,20],["expired",0.2,null]
  ])
  const opacityOf = (frame,id) => frame.marks.find(m=>m.id===id)?.opacity ?? 1
  for (const [id,expected] of [["0",0.4],["2",0.6],["4",1]]) {
    assert.ok(Math.abs(opacityOf(samples[0],id) - expected) < 1e-12)
  }
  const [short,long] = replayOnBothTargets([
    {op:"open",now:0,animation:{age:{basis:"rank",curve:"step",stepAfterRows:2,minOpacity:0.3}},reduced,marks:observations.slice(2)},
    {op:"commit",now:15,marks:observations}
  ])
  for (const frame of [short,long]) {
    assert.deepEqual(["2","3","4"].map(id=>opacityOf(frame,id)),[0.3,1,1])
    assert.equal(frame.nextMs,null)
  }
  const [instant] = replayOnBothTargets([
    {op:"open",now:0,animation:{stale:{afterMs:10,graded:{agingAt:0,staleAt:0,expiredAt:0}}},reduced,marks:[]}
  ])
  assert.deepEqual([instant.status,instant.nextMs],["expired",null])
}

// Two independently published hosts must share one compile/fetch for the same asset.
const browserHost = await import("../packages/browser/dist/animation.js")
const staticHost = await import("../packages/static-host/dist/animation.js")
const realFetch = globalThis.fetch
let fetches = 0
let owners = []
try {
  globalThis.fetch = async () => {
    fetches++
    return new Response(readFileSync("packages/animation/dist/semiotic_motion.wasm"), {headers:{"Content-Type":"application/wasm"}})
  }
  owners = [browserHost,staticHost].map(host => host.attachAnimation(null,{changes:true},{paint(){}}))
  await Promise.all(owners.map(owner => owner.ready))
  assert.equal(fetches,1,"one compile for identical WASM in different host packages")
} finally {
  globalThis.fetch = realFetch
  for (const owner of owners) owner.dispose()
}

const sparse = attachAnimation(null, {changes:true}, {source:motion,paint(){}})
const targets = Array.from({length:1024}, (_,i) => ({id:String(i),x:i,y:0}))
sparse.commit(targets)
await sparse.ready
const bytes = sparse.lastTransfer.bytes
targets[15].x = -2
sparse.commit(targets)
assert.equal(sparse.lastTransfer.operation,"patch")
assert.equal(sparse.lastTransfer.rows,1)
assert.ok(sparse.lastTransfer.bytes < bytes / 100)
assert.deepEqual(sparse.current.changes,{added:0,updated:1,removed:0})
sparse.dispose()

const config = {changes:true,highlight:{when:"attention",warningAbove:2},texture:true,flow:true}
const options = async file => ({source:await wasm("packages/layout-feed/dist/"+file+".wasm"),animationSource:motion,animation:config})
const graphOptions = await options("network-author")
const network = read("fixtures/network-author/flows.json").find(c => c.input.kind === "process").input
const graph = await createNetworkChart(network,graphOptions)
graph.animation.setReducedMotion("reduce")
const scene = graph.snapshot().candidates[graph.snapshot().ranking.selected].scene
const path = scene.edges.find(e => e.motionPath)
assert.ok(path?.motionPath.length === 2)
assert.ok(graph.animation.current.particles.length)
assert.ok(graph.animation.current.particles.every(p => p.stationary))
assert.ok(graph.animation.current.textureAreas.every(mark => mark.kind === "rect"))
graph.dispose()
const matrix = read("fixtures/network-author/families.json").find(c=>c.input.kind === "matrix").input
const cells = await createNetworkChart(matrix,graphOptions)
cells.animation.setReducedMotion("reduce")
assert.equal(cells.animation.current.particles.length,0)
assert.ok(cells.animation.current.textureAreas.some(m=>m.id.startsWith("cell:")))
cells.dispose()
const physical = read("fixtures/physics/lower-bound.json")
const {bodies,...physicsConfig} = physical
const physics = await createPhysicsChart(physicsConfig,await options("physics-feed"))
physics.push(bodies)
assert.equal(physics.animation.current.changes.added,bodies.length)
physics.dispose()
const {animation: _config, ...countOptions} = await options("count-feed")
const hist = await createCountChart({chart:"histogram",capacity:3,x:{start:0,step:1,bins:2},
  animation:{...config,texture:{when:"pending"},dataState:{"bin:0":"pending","bin:1":"projected"}}},countOptions)
hist.push([{x:0},{x:1}])
assert.equal(hist.animation.current.changes.added,2)
hist.animation.setPaused(true)
hist.push({x:1})
assert.equal(hist.snapshot().counts[1],2)
hist.animation.setPaused(false)
assert.deepEqual(hist.animation.current.textureAreas.map(m=>m.id),["bin:0"])
assert.equal(hist.animation.current.marks.find(m=>m.id==="bin:1").dataState,"projected")
hist.dispose()
const projected = await createCountChart({chart:"histogram",capacity:3,x:{start:0,step:1,bins:2},animation:{texture:{when:"pending"}}},
  {...countOptions,projectAnimation: frame => [{id:"display",kind:"rect",x:0,y:0,width:4,height:frame.counted,dataState:"pending"}]})
assert.equal(projected.animation.current.marks[0].dataState,"pending")
projected.push({x:1})
assert.equal(projected.animation.current.textureAreas[0].height,1)
projected.dispose()
// A projection failure must never invite a caller to retry an already accepted data push.
let broken = false
const recovered = await createCountChart({chart:"histogram",capacity:4,x:{start:0,step:1,bins:2},animation:{changes:true}},
  {...countOptions,projectAnimation: frame => {
    if (broken) throw Error("projection unavailable")
    return [{id:"n",x:frame.counted,y:0}]
  }})
broken = true
assert.equal(recovered.push({x:0}).counted,1)
assert.match(recovered.presentationError.message,/projection unavailable/)
broken = false
assert.equal(recovered.push({x:1}).counted,2)
assert.equal(recovered.presentationError,null)
assert.equal(recovered.animation.current.marks[0].x,2)
recovered.dispose()
const time = await createTimeChart({chart:"waterfall",capacity:3,plot:{width:200,height:100}},await options("time-plot"))
time.push([{id:"a",time:1,value:4},{id:"b",time:2,value:-2}])
assert.deepEqual(time.animation.current.textureAreas.map(v=>v.id),["a","b"])
time.dispose()
const plain = await createCountChart({chart:"histogram",animation:true,capacity:1,x:{start:0,step:1,bins:2}}, {source:await wasm("packages/layout-feed/dist/count-feed.wasm"),animation:false,animationSource:"/must-not-fetch.wasm"})
assert.equal(plain.animation,undefined)
plain.dispose()
console.log("Author schema, native and WASM admission and ordinary network, physics, count and time chart animation verified.")
