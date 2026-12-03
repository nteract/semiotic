import { execFileSync } from "node:child_process"

/** Build the historical comparison only for its offline gallery and parity test. */
export function buildTimeReplay() {
  const root = new URL("../", import.meta.url)
  const result = execFileSync("cargo", ["build", "--locked", "--release", "-p", "semiotic4-static",
    "--features", "historical-swarm-replay", "--example", "time_plot_replay", "--target", "wasm32-unknown-unknown",
    "--message-format=json-render-diagnostics"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
  const artifact = result.trim().split("\n").map(line => JSON.parse(line))
    .find(message => message.reason === "compiler-artifact" && message.target.name === "time_plot_replay")
  const binary = artifact?.filenames.find(path => path.endsWith(".wasm"))
  if (!binary) throw Error("Cargo did not produce the historical time-plot WASM")
  return binary
}
