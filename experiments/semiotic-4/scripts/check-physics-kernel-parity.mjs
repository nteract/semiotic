import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { resolve } from "node:path"

const [binary, reference] = process.argv.slice(2)
if (!binary || !reference) throw Error("Usage: node scripts/check-physics-kernel-parity.mjs BINARY V3_INSTALLATION")
const native = resolve(binary)
const load = createRequire(resolve(reference, "package.json"))
assert.equal(load("semiotic/package.json").version, "3.15.0")
const { createDefaultPhysicsEngineAdapter } = load("semiotic/physics")

// One Rust tick spans 1/32 s here. This binary-exact unit conversion keeps
// a v3 px/s velocity and px/s² acceleration directly comparable to the
// Rust chart-grid's displacement/tick and displacement/tick².
const rate = 32
const pt = (x, y) => ({ x, y })
const body = (id, x, y, vx, vy, fixed = false) => ({
  id, radius: 3, position: pt(x, y), velocity: pt(vx, vy), target: pt(x, y), alternatives: [], fixed
})
const common = { version: 1, chart: "StreamPhysicsFrame", width: 256, height: 256,
  priority: "separation", budget: 32 }

function traces(request) {
  const result = JSON.parse(execFileSync(native, { input: JSON.stringify(request), encoding: "utf8" }))
  const world = createDefaultPhysicsEngineAdapter({
    fixedDt: 1 / rate, gravity: pt(request.gravity.x * rate ** 2, request.gravity.y * rate ** 2),
    velocityDamping: 1, maxVelocity: 0, restitution: 1, friction: 0, sleepAfter: 1000
  })
  try {
    for (const b of request.bodies) {
      world.spawn({ id: b.id, ...b.position, vx: b.velocity.x * rate, vy: b.velocity.y * rate,
        shape: { type: "circle", radius: b.radius }, mass: 1, restitution: 1, friction: 0,
        ...(b.fixed ? { fixedPosition: b.position } : {}) })
    }
    const baseline = []
    for (let t = 0; t <= request.ticks; t++) {
      if (t > 0) world.step(1 / rate)
      // The public adapter owns its internal ordering. Bind observations to identities.
      baseline.push(request.bodies.map(b => {
        const { x, y, vx, vy } = world.readBody(b.id)
        return { x, y, vx: vx / rate, vy: vy / rate }
      }))
    }
    return { baseline, candidate: result.trace }
  } finally {
    world.dispose()
  }
}

for (const g of [pt(0,0), pt(1,-1), pt(-1,2), pt(2,1)]) {
  const flight = traces({ ...common, ticks: 6, gravity: g, contacts: "exchange", bodies: [
    body("z",62,48,1,2), body("a",170,84,-3,1), body("fixed",125,195,0,0,true)
  ] })
  assert.deepEqual(flight.candidate, flight.baseline)
}
// An approaching, already-overlapping pair has the same equal-mass elastic
// normal impulse in both models. The existing engine additionally projects
// the penetration continuously, while the native trace retains tick positions.
const impact = traces({ ...common, ticks: 1, gravity: pt(0,0), contacts: "exchange",
  bodies: [body("west",8,14,2,0), body("east",16,14,-1,0)] })
const velocities = frame => frame.map(({ vx, vy }) => [vx, vy])
assert.deepEqual(velocities(impact.candidate[1]), [[-1,0],[2,0]])
assert.deepEqual(velocities(impact.candidate[1]), velocities(impact.baseline[1]))
const distance = frame => frame[1].x - frame[0].x
assert.equal(distance(impact.candidate[1]), 5)
assert.ok(distance(impact.baseline[1]) > 5 && distance(impact.baseline[1]) <= 6)
console.log("Physics parity passed: 84 free-flight/fixed-body states, equal-mass head-on impulse and the positional correction boundary.")
