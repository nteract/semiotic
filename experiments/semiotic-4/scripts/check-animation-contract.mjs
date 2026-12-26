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
// Timing a design system brings: a curve by its control points, an eased front,
// duration from distance, an exit-first sequence and one mark's own timing.
valid.push(
  {transition:{easing:[0.25,0.1,0.25,1]}},
  {transition:{easing:[0.34,1.56,0.64,1]}},
  {transition:{front:true,order:"x"}},
  {transition:{front:{durationMs:500,easing:"linear",markDurationMs:120}}},
  {transition:{sequence:"exitFirst"}},
  {transition:{travel:{steps:[{upTo:40,durationMs:150},{durationMs:400}],per:"mark"}}},
  {transition:{marks:{a:{delayMs:10,durationMs:20,easing:"linear"},b:{}}}}
)
invalid.push(
  {transition:{easing:[1.5,0,0,1]}}, {transition:{easing:[0,0,1]}}, {transition:{easing:[0,9,1,1]}},
  {transition:{easing:"bounce"}}, {transition:{easing:null}},
  {transition:{front:{speed:1}}}, {transition:{front:{easing:[0,0,2,1]}}}, {transition:{front:{markDurationMs:60001}}},
  {transition:{sequence:"enterFirst"}},
  {transition:{travel:{}}}, {transition:{travel:{steps:[]}}}, {transition:{travel:{steps:[{upTo:-1,durationMs:1}]}}},
  {transition:{travel:{steps:[{upTo:5}]}}}, {transition:{travel:{steps:[{upTo:5,durationMs:1}],per:"chart"}}},
  {transition:{marks:{a:{delayMs:-1}}}}, {transition:{marks:{"":{}}}}, {transition:{marks:{a:{speed:1}}}}
)
// JSON Schema validates individual fields. Numeric relationships require the native validator.
const invalidRelationships = [
  {stale:{graded:{agingAt:2,staleAt:1}}},
  {stale:{graded:{agingOpacity:0.2,staleOpacity:0.3}}},
  {stale:{afterMs:86400000,graded:{expiredAt:25}}},
  {transition:{front:true,staggerMs:10}},
  {transition:{travel:{steps:[{durationMs:1},{upTo:5,durationMs:1}]}}},
  {transition:{travel:{steps:[{upTo:9,durationMs:1},{upTo:5,durationMs:1}]}}}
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
    "scripts/wasm-motion-trace.mjs", "packages/animation/dist/semiotic_motion.wasm"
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

// The hosts' shared package and the standalone animation package each ship the client.
// A page that holds both must share one compile/fetch for the same asset.
const sharedHosts = await import("../packages/host-core/dist/animation.js")
const standalone = await import("../packages/animation/dist/animation.js")
const realFetch = globalThis.fetch
let fetches = 0
let owners = []
try {
  globalThis.fetch = async () => {
    fetches++
    return new Response(readFileSync("packages/animation/dist/semiotic_motion.wasm"), {headers:{"Content-Type":"application/wasm"}})
  }
  owners = [sharedHosts,standalone].map(host => host.attachAnimation(null,{changes:true},{paint(){}}))
  await Promise.all(owners.map(owner => owner.ready))
  assert.equal(fetches,1,"one compile for identical WASM in different packages")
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

// A front, a travel scale, an exit-first sequence and one mark's own timing
// schedule every mark the same way natively and in WebAssembly.
const row = Array.from({length:7}, (_,i) => ({id:"m"+i,kind:i%2?"rect":"point",x:i*13.7,y:i*3.1,width:6,height:9+i,baseline:40}))
const timing = {durationMs:420,order:"x",enter:"grow",easing:[0.2,0,0,1],front:{easing:[0.3,0.1,0.2,1],markDurationMs:90},
  sequence:"exitFirst",travel:{steps:[{upTo:20,durationMs:120},{upTo:60,durationMs:240},{durationMs:420}],per:"mark"},
  marks:{m3:{delayMs:35,easing:"easeInOut"}}}
const timed = replayOnBothTargets([
  {op:"open",now:0,animation:{transition:timing},marks:row},
  ...[40,170,333,520].map(now => ({op:"sample",now})),
  {op:"commit",now:600,marks:row.slice(2).map(m => ({...m,x:m.x+31}))},
  ...[640,700,790,1100,1500].map(now => ({op:"sample",now})),
  {op:"open",now:1600,animation:{transition:{...timing,front:true}},marks:row},
  ...[1700,1900,2300].map(now => ({op:"sample",now}))
])
assert.deepEqual(timed.flatMap(frame => frame.transitions ?? []),[
  {event:"start",entrance:true},{event:"end",reason:"done",entrance:true},
  {event:"start",entrance:false},{event:"end",reason:"done",entrance:false},
  {event:"start",entrance:true},{event:"end",reason:"done",entrance:true}
])
// While the two removed marks leave, the marks that stay have not begun to move.
assert.ok(timed[6].marks.filter(m => !m.exiting).every(m => m.x === row.find(r => r.id === m.id).x))
assert.ok(timed[6].marks.some(m => m.exiting))

// A controller says when its chart comes to rest, and a front needs ordered commits.
// A renderer can subscribe to the current run while painting its very first frame.
let fromPaint
const observed = attachAnimation(null, { transition: true }, { source: motion, paint(frame) {
  if (!frame.transitions?.some(event => event.event === "start")) return
  assert.equal(observed.transitioning, true)
  fromPaint = observed.finished()
  observed.dispose()
} })
observed.commit([{ id: "first", x: 0, y: 0 }])
await observed.ready
assert.deepEqual(await fromPaint, { reason: "interrupted", entrance: true })
assert.equal(observed.transitioning, false)

const ends = []
const settling = attachAnimation(null,{transition:{durationMs:30,easing:"linear"}},{source:motion,paint(){},onTransitionEnd:end => ends.push(end)})
settling.commit([{id:"a",x:0,y:0}])
await settling.ready
assert.equal(settling.transitioning,true)
const heard = []
const stopHearing = settling.onTransitionEnd(end => heard.push(end))
assert.deepEqual(await settling.finished(),{reason:"done",entrance:true})
assert.equal(settling.transitioning,false)
assert.deepEqual(await settling.finished(),{reason:"done",entrance:false})
stopHearing()
settling.commit([{id:"a",x:9,y:0}])
assert.equal(settling.transitioning,true)
const cut = settling.finished()
settling.dispose()
assert.deepEqual(await cut,{reason:"interrupted",entrance:false})
assert.deepEqual(ends,[{reason:"done",entrance:true},{reason:"interrupted",entrance:false}])
assert.deepEqual(heard,[{reason:"done",entrance:true}])
const fronted = attachAnimation(null,{transition:{front:true}},{source:motion,paint(){}})
fronted.commit([{id:"a",x:0,y:0}])
await fronted.ready
assert.equal(fronted.canPatch,false)
fronted.dispose()

const config = {changes:true,highlight:{when:"attention",warningAbove:2},texture:true,flow:true}
const options = async file => ({source:await wasm("packages/layout-feed/dist/"+file+".wasm"),animationSource:motion,animation:config})
const graphOptions = await options("network-author")
const network = read("fixtures/network-author/flows.json").find(c => c.input.kind === "process").input
const networkEnds = []
const movingGraph = await createNetworkChart(network, { ...graphOptions, animation: { transition: { durationMs: 100 } },
  onTransitionEnd: end => networkEnds.push(end) })
assert.deepEqual(await movingGraph.animation.finished(), { reason: "done", entrance: true })
assert.deepEqual(networkEnds, [{ reason: "done", entrance: true }])
movingGraph.dispose()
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
// A trap stops an animation's engine for good. Every later commit reports the
// same fault, which shows that the engine was not entered again.
const { trappingPort } = await import("../packages/host-core/test/trapping-engine.mjs")
const faults = []
const halted = attachAnimation(null,{changes:true},{source:await WebAssembly.compile(trappingPort("motion",{traps:["motion_call"],constants:{motion_close:0}})),paint(){},onError:error => faults.push(error)})
await assert.rejects(halted.ready,{code:"engineFault",message:/^The animation engine stopped and cannot continue: /})
halted.commit([{id:"a",x:1,y:1}])
halted.commit([{id:"a",x:2,y:1}])
assert.equal(faults.length,3)
assert.ok(faults.every(error => error === faults[0] && error === halted.error))
halted.dispose()
const stoppedEnds = []
const active = attachAnimation(null, {transition:true}, {
  source: trappingPort("motion", {
    trapAfterFirst: "motion_call",
    constants: { motion_close: 0 },
    reply: JSON.stringify({ transitions: [{ event: "start", entrance: true }], nextMs: null })
  }),
  paint() {},
  onTransitionEnd: end => stoppedEnds.push(end),
  onError: error => faults.push(error)
})
active.commit([{id:"a",x:1,y:1}])
await active.ready
assert.equal(active.transitioning, true)
const interrupted = active.finished()
active.commit([{id:"a",x:2,y:1}])
assert.equal(active.error.code, "engineFault")
assert.equal(active.transitioning, false)
assert.deepEqual(await interrupted, { reason: "interrupted", entrance: true })
active.dispose()
assert.deepEqual(stoppedEnds, [{ reason: "interrupted", entrance: true }])
// Charts that play one module share one instance of it. This module stops at its second call,
// and it is the second chart that makes it. The first carries on in a fresh instance.
const made = [], { Instance } = WebAssembly
WebAssembly.Instance = new Proxy(Instance, { construct(target, given) { made.push(given[0]); return new target(...given) } })
try {
  const instances = module => made.filter(used => used === module).length
  const still = JSON.stringify({ nextMs: null })
  const twice = await WebAssembly.compile(trappingPort("motion", { trapAfterFirst: "motion_call", constants: { motion_close: 0 }, reply: still }))
  const one = attachAnimation(null, { changes: true }, { source: twice, paint() {}, onError() {} })
  await one.ready
  const two = attachAnimation(null, { changes: true }, { source: twice, paint() {}, onError() {} })
  await assert.rejects(two.ready, { code: "engineFault" })
  assert.equal(instances(twice), 1)
  one.commit([{ id: "a", x: 1, y: 1 }])
  assert.equal(one.error, null)
  assert.equal(instances(twice), 2)
  two.commit([{ id: "a", x: 1, y: 1 }])
  assert.equal(two.error.code, "engineFault")
  one.dispose()
  two.dispose()
  // A chart whose marks were in an instance that stopped opens again where they came to rest.
  // Here the instance stops as another chart leaves it.
  const leaving = await WebAssembly.compile(trappingPort("motion", { traps: ["motion_close"], constants: { motion_call: 0 }, reply: still }))
  const staying = attachAnimation(null, { changes: true }, { source: leaving, paint() {}, onError() {} })
  const gone = attachAnimation(null, { changes: true }, { source: leaving, paint() {}, onError() {} })
  await Promise.all([staying.ready, gone.ready])
  staying.commit([{ id: "a", x: 1, y: 1 }])
  gone.dispose()
  assert.equal(instances(leaving), 1)
  staying.commit([{ id: "a", x: 2, y: 1 }])
  assert.equal(staying.error, null)
  assert.equal(staying.lastTransfer.operation, "commit")
  assert.equal(instances(leaving), 2)
  staying.dispose()
  // Refuse the replay once. A later commit cannot use a player that never opened.
  const replay = attachAnimation(null, { changes: true }, { source: leaving, paint() {}, onError() {} })
  const neighbor = attachAnimation(null, { changes: true }, { source: leaving, paint() {}, onError() {} })
  await Promise.all([replay.ready, neighbor.ready])
  replay.commit([{ id: "a", x: 1, y: 1 }])
  neighbor.dispose()
  let inputs = 0
  const counting = WebAssembly.Instance
  WebAssembly.Instance = new Proxy(Instance, { construct(target, given) {
    const { exports } = new target(...given)
    return { exports: { ...exports, motion_input(n) { return ++inputs === 1 ? 0 : exports.motion_input(n) } } }
  } })
  try {
    replay.commit([{ id: "a", x: 2, y: 1 }])
    const error = replay.error
    assert.equal(error.code, "engineFault")
    assert.match(error.message, /input exceeds/)
    replay.commit([{ id: "a", x: 3, y: 1 }])
    assert.equal(replay.error, error)
    assert.equal(inputs, 1)
  } finally {
    WebAssembly.Instance = counting
    replay.dispose()
  }
  // A module from before charts shared an instance would play every chart's marks as one.
  const single = attachAnimation(null, { changes: true }, { source: trappingPort("motion", { constants: { motion_call: 0 } }), paint() {}, onError() {} })
  await assert.rejects(single.ready, /Incompatible animation WASM/)
  single.dispose()
} finally { WebAssembly.Instance = Instance }
console.log("Author schema, native and WASM admission, a stopped engine, a shared engine and ordinary network, physics, count and time chart animation verified.")
