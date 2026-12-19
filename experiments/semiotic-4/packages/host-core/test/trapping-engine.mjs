// A hand-assembled engine for tests. Each name in `constants` is an export
// that returns its number, and each name in `traps` is an export that stops
// the way a panic does. Every function takes up to three integers and
// ignores them, so one signature serves every host's ABI. The reply bytes
// sit at offset 16 of a one-page memory.
const text = value => [...new TextEncoder().encode(value)]
function leb(value, signed = false) {
  const out = []
  for (;;) {
    const byte = value & 0x7f
    value >>= 7
    const done = signed ? (value === 0 && !(byte & 0x40)) || (value === -1 && byte & 0x40) : value === 0
    out.push(done ? byte : byte | 0x80)
    if (done) return out
  }
}
const vec = items => [...leb(items.length), ...items.flat()]
const section = (id, body) => [id, ...leb(body.length), ...body]
const body = code => [...leb(code.length + 2), 0, ...code, 0x0b]

export const REPLY_OFFSET = 16
export const INPUT_OFFSET = 1024

export function trappingEngine({ constants = {}, traps = [], trapAfterFirst, reply = "{}" }) {
  const names = [...Object.keys(constants), ...traps]
  if (trapAfterFirst) names.push(trapAfterFirst)
  const bytes = text(reply)
  // A mutable flag lets the host open normally and trap on its next call.
  const once = trapAfterFirst ? [body([
    0x23, 0, 0x04, 0x40, 0x00, 0x0b, // if global[0] then unreachable
    0x41, 1, 0x24, 0, 0x41, 0 // global[0] = 1, return 0
  ])] : []
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vec([[0x60, 3, 0x7f, 0x7f, 0x7f, 1, 0x7f]])),
    ...section(3, vec(names.map(() => [0]))),
    ...section(5, vec([[0, 1]])),
    ...(trapAfterFirst ? section(6, vec([[0x7f, 1, 0x41, 0, 0x0b]])) : []),
    ...section(7, vec([[...leb(6), ...text("memory"), 2, 0],
      ...names.map((name, index) => [...leb(name.length), ...text(name), 0, ...leb(index)])])),
    ...section(10, vec([...Object.values(constants).map(value => body([0x41, ...leb(value, true)])),
      ...traps.map(() => body([0x00])), ...once])),
    ...section(11, vec([[0, 0x41, REPLY_OFFSET, 0x0b, ...leb(bytes.length), ...bytes]]))])
}

/** The exports a byte-exchanging host reads, under its own prefix, plus what stops. */
export function trappingPort(prefix, { input = prefix + "_input", version, traps, trapAfterFirst, constants = {}, reply = "{}" }) {
  return trappingEngine({ reply, traps, trapAfterFirst, constants: {
    ...(version ? { [version]: 1 } : {}),
    [input]: INPUT_OFFSET,
    [prefix + "_output_ptr"]: REPLY_OFFSET,
    [prefix + "_output_len"]: text(reply).length,
    ...constants
  } })
}
