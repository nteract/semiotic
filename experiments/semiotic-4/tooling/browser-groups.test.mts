import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"

const github = new URL("../../../.github/", import.meta.url)
const workflow = readFileSync(new URL("workflows/semiotic-4.yml", github), "utf8")
const shell = fileURLToPath(new URL("v4-browser-shell.sh", github))

function bash(script: string, fail = "") {
  const result = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
    encoding: "utf8", env: { ...process.env, FAIL: fail, BROWSER_SHELL: shell }, timeout: 10000
  })
  if (result.error) throw result.error
  return result
}

test("browser image download and host build both have to succeed", () => {
  const script = `
    docker() {
      [[ "$1" == pull ]] || return 2
      if [[ "$FAIL" == pull ]]; then return 17; fi
    }
    source "$BROWSER_SHELL" --build /dev/stdin <<< 'if [[ "$FAIL" == build ]]; then exit 19; fi'
  `
  assert.equal(bash(script).status, 0)
  assert.equal(bash(script, "pull").status, 17)
  assert.equal(bash(script, "build").status, 19)
})

test("the streaming step checks every requested engine and propagates failures in each group", () => {
  // Run the actual job body with stand-ins for the independent browser commands.
  const body = workflow.split("      - name: Exercise ordinary data and push charts\n")[1]
    .split("        run: |\n")[1].split("\n      - ")[0].replace(/^ {10}/gm, "")
  const script = (engines = "chromium firefox webkit") => `
    ENGINES="${engines}"
    run_check() {
      echo "$SCATTER_BROWSER $1"
      if [[ "$1" == "$FAIL" ]]; then return 23; fi
    }
    node() { run_check "$1"; }
    semiotic-xtask() { run_check "$2"; }
    ${body}
  `
  const success = bash(script())
  assert.equal(success.status, 0, success.stderr)
  for (const engine of ["chromium", "firefox", "webkit"])
    assert.ok(success.stdout.includes(engine + " chart-answers\n"))
  const pr = bash(script("chromium"))
  assert.equal(pr.status, 0, pr.stderr)
  for (const engine of ["chromium", "firefox", "webkit"])
    assert.ok(pr.stdout.includes(engine + " scripts/check-chart-labels.mjs\n"))
  assert.equal(bash(script("chromium"), "scripts/check-chart-labels.mjs").status, 23)
  for (const [group, command] of [
    ["engines", "frame-annotations"],
    ["display", "scripts/check-chart-furniture.mjs"],
    ["adapters", "framework-chart-feeds"]
  ]) {
    const failure = bash(script(), command)
    assert.equal(failure.status, 23, failure.stderr)
    assert.ok(failure.stdout.includes("Failed " + group + " checks"))
  }
})
