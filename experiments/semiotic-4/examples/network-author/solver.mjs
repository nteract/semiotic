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
  let api = instance.exports
  if (api.network_abi_version() !== 1)
    throw new Error("Unsupported network solver version")
  const encode = new TextEncoder()
  const decode = new TextDecoder()
  // A trap leaves the instance's memory in an unknown state. The solver reports
  // it as `engineFault` and never enters that instance again.
  let fault
  function render(data) {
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
  return function solve(input) {
    if (fault) throw fault
    const data = encode.encode(JSON.stringify(input))
    try {
      return render(data)
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      api = undefined
      fault = Object.assign(
        new Error(
          "The network engine stopped and cannot continue: " + error.message
        ),
        { code: "engineFault" }
      )
      throw fault
    }
  }
}
