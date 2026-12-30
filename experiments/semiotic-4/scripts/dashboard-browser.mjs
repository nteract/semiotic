import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { serve } from "./serve-consumer.mjs"

// Keep the packed import map, data and server requests. Mount the owners ourselves
// so the dashboard's own resize and correction handlers cannot race these checks.
export async function withDashboard(artifact, engine, check, init, deviceScaleFactor = 1) {
  assert.ok(artifact, "Pass the regional-upgrade artifact directory")
  const browser = await createRequire(import.meta.url)("playwright")[engine].launch()
  try {
    const site = await serve(resolve(artifact))
    try {
      const page = await browser.newPage({ deviceScaleFactor, reducedMotion: "reduce" })
      const errors = []
      page.on("pageerror", error => errors.push(error.message))
      if (init) await page.addInitScript(init)
      await page.route("**/plain.mjs", route => route.fulfill({ contentType: "text/javascript", body: "" }))
      await page.goto(site.url + "plain/")
      const reports = await page.evaluate(async () => {
        const reports = JSON.parse(document.getElementById("reports").textContent)
        document.querySelectorAll("link[rel=stylesheet], style").forEach(node => node.remove())
        document.body.replaceChildren(document.createElement("main"))
        document.body.style.margin = "0"
        window.staticHost = await import("@semiotic/static-host")
        window.scatterHost = await import("@semiotic/scatter-host")
        return Promise.all(["original", "corrected"].map(async (file, i) => {
          const rows = await (await fetch("./" + file + ".json")).json()
          return Object.fromEntries(["daily", "regional", "posted"].map(id =>
            [id, { request: reports[i][id].request, rows: rows[id] }]))
        }))
      })
      await check(page, reports, browser.version())
      assert.deepEqual(errors, [])
    } finally { await site.close() }
  } finally { await browser.close() }
}
