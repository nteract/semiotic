// Verify public headless owners from accepted source through the actual WASM route geometry.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createNetworkChart } from "../packages/layout-feed/index.mjs"
import { networkMarks } from "../packages/layout-feed/animation.mjs"

const read = path => JSON.parse(readFileSync(path))
const load = path => WebAssembly.compile(readFileSync(path))
const source = await load(process.argv[2] ?? "packages/layout-feed/dist/network-author.wasm")
const animationSource = await load(process.argv[3] ?? "packages/animation/dist/semiotic_motion.wasm")
const open = (input, animation = {flow:true, changes:true}) =>
  createNetworkChart(input, {source, animationSource, animation})
const sceneOf = r => r.candidates?.[r.ranking?.selected]?.scene ?? r.scene
const close = (a,b,tol=0.003) => assert.ok(Math.abs(a-b) < tol, `Expected ${a} near ${b}`)

const families = read("fixtures/network-author/families.json").map(f => f.input)
const flows = read("fixtures/network-author/flows.json").map(f => f.input)
const optimal = ["arc-optimal","radial-optimal","chord-optimal","matrix-optimal","force-optimal","orbit-optimal",
  "circlepack-optimal","treemap-optimal","hierarchy-optimal","process-arrangement","dag-optimal","circular-optimal"]
  .map(id => read("fixtures/network/" + id + ".json"))
const hierarchy = optimal.find(f => f.kind === "tree-optimal")
optimal.push(...["cluster-optimal","partition-optimal"].map(kind => ({...hierarchy,kind})))
const sankey = flows.find(f => f.kind === "sankey")
if (sankey) optimal.push({kind:"sankey-optimal",nodes:sankey.nodes,edges:sankey.edges})
let expanded = 0
for (const fixture of [...families,...flows,...optimal]) {
  const {includeScene: ignored, ...input} = fixture
  const chart = await open(input)
  try {
    chart.animation.setReducedMotion("reduce")
    const snapshot = chart.snapshot()
    const scene = sceneOf(snapshot)
    assert.ok(scene?.nodes.length, input.kind)
    const marks = networkMarks(snapshot)
    assert.equal(new Set(marks.map(m => m.id)).size,marks.length)
    assert.equal(marks.filter(m => m.id.startsWith("node:")).length,scene.nodes.length)
    const paths = marks.filter(m => m.kind === "path")
    const particles = chart.animation.current.particles
    for (const edge of scene.edges) {
      if (edge.shape === "cell") {
        assert.ok(edge.motionRect.every(Number.isFinite))
      } else {
        assert.ok(edge.motionPath?.length > 1, input.kind)
        assert.ok(edge.motionPath.flat().every(Number.isFinite))
      }
      if (edge.transform?.startsWith("scale(")) {
        const a = scene.nodes.find(n => n.id === edge.source)
        const b = scene.nodes.find(n => n.id === edge.target)
        const start = edge.motionPath[0], end = edge.motionPath.at(-1)
        close(start[0],a.x)
        close(start[1],a.y)
        close(end[0],b.x)
        close(end[1],b.y)
        expanded++
      }
    }
    const routeIds = new Set(paths.map(m => m.id))
    for (const p of particles) assert.ok(p.stationary && routeIds.has(p.id))
    if (paths.length) assert.ok(particles.length, input.kind)
    else assert.equal(particles.length,0)
  } finally { chart.dispose() }
}
assert.ok(expanded > 0,"Expected expanded force/orbit routes in the fixture suite")

const a = "a".repeat(128), b = "b".repeat(128)
for (const input of [
  {kind:"matrix",nodes:[{id:a},{id:b}],edges:[{id:"value",source:a,target:b,value:1}]},
  {kind:"arc",nodes:[{id:a},{id:b}],edges:[{id:"\\".repeat(128),source:a,target:b,value:1}]}
]) {
  const h = await open(input)
  assert.ok(networkMarks(h.snapshot()).some(m => [...m.id].length > 256))
  h.dispose()
}
const chord = await open({kind:"chord",nodes:[{id:"a",group:"east"},{id:"b",group:"west"}],
  edges:[{id:"a-to-b",source:"a",target:"b",value:1},{id:"loop",source:"a",target:"a",value:1}]},
  {changes:true,flow:{colorBy:"source",colors:{east:"#aaa",west:"#bbb"}}})
chord.animation.setReducedMotion("reduce")
const direction = (a,b) => "chord:" + JSON.stringify([a,b])
const fwdId = direction("a","b"), revId = direction("b","a")
const before = networkMarks(chord.snapshot())
const loop = before.find(m => m.id === direction("a","a"))
const [start,ctrl,end] = loop.path
assert.ok(Math.abs((start[0]-ctrl[0])*(end[1]-ctrl[1])-(start[1]-ctrl[1])*(end[0]-ctrl[0])) > 1)
assert.equal(chord.animation.current.flowColors.get(fwdId),"#aaa")
chord.push({edges:[{id:"b-to-a",source:"b",target:"a",value:5}]})
const after = networkMarks(chord.snapshot())
const forward = after.find(m => m.id === fwdId), reverse = after.find(m => m.id === revId)
assert.deepEqual([forward.value,forward.group,forward.sourceGroup,forward.targetGroup],[1,"a-to-b","east","west"])
assert.deepEqual([reverse.value,reverse.group,reverse.sourceGroup,reverse.targetGroup],[5,"b-to-a","west","east"])
assert.deepEqual(forward.path, reverse.path.slice().reverse())
assert.equal(chord.animation.current.changes.removed,0)
assert.equal(chord.animation.current.changes.added,1)
assert.equal(chord.animation.current.flowColors.get(fwdId),"#aaa")
assert.equal(chord.animation.current.flowColors.get(revId),"#bbb")
chord.dispose()

for(const [input,animation] of [[{...optimal[0],includeScene:false},{flow:true}],[optimal[0],{stale:true}]]) {
  const request = {...input}
  if (animation.stale) delete request.includeScene
  const chart = await open(request,animation)
  assert.equal(chart.snapshot().scene,undefined)
  chart.dispose()
}
console.log("Network motion verified across native families, optimal scenes, expanded routes, maximum IDs, chords and direction colors.")
