export async function initSolver(bytes) {
  if (!bytes) {
    const response = await fetch(
      new URL("../../target/network-author.wasm", import.meta.url)
    )
    if (!response.ok)
      throw new Error("Build the network author WASM to open this review.")
    bytes = await response.arrayBuffer()
  }
  const { instance } = await WebAssembly.instantiate(bytes)
  const api = instance.exports
  if (api.network_abi_version() !== 1)
    throw new Error("Unsupported network solver version")
  const encode = new TextEncoder()
  const decode = new TextDecoder()
  return function solve(input) {
    const data = encode.encode(JSON.stringify(input))
    const address = api.network_input(data.length)
    if (!address) throw new RangeError("Network input must fit in 512 KiB")
    new Uint8Array(api.memory.buffer, address, data.length).set(data)
    const status = api.network_render()
    const output = new Uint8Array(
      api.memory.buffer,
      api.network_output_ptr(),
      api.network_output_len()
    )
    const result = JSON.parse(decode.decode(output))
    if (status) throw new Error(result.error)
    return result
  }
}
