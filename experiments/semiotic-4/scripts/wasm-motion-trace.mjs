// The native trace CLI and the browser share a command-array replay format.
import { readFileSync } from "node:fs"

const bytes = readFileSync(process.argv[2])
const { instance } = await WebAssembly.instantiate(bytes)
const api = instance.exports
const decode = new TextDecoder("utf-8", { fatal: true })
const encode = new TextEncoder()
const frames = []
for (const command of JSON.parse(readFileSync(0, "utf8"))) {
  const input = encode.encode(JSON.stringify(command))
  const ptr = api.motion_input(input.length)
  if (!ptr) throw new Error("Motion input capacity exceeded")
  new Uint8Array(api.memory.buffer, ptr, input.length).set(input)
  const status = api.motion_call()
  const output = new Uint8Array(api.memory.buffer, api.motion_output_ptr(), api.motion_output_len())
  const frame = JSON.parse(decode.decode(output))
  if (status !== 0) throw new Error(frame.error)
  frames.push(frame)
}
process.stdout.write(JSON.stringify(frames))
