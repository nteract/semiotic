// Exercise the exact page a facilitator uses with an external device profiler.
import assert from "node:assert/strict"
import { resolve } from "node:path"
import { createRequire } from "node:module"
import { serve } from "./serve-consumer.mjs"

const engine = process.env.UPGRADE_BROWSER ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const browser = await createRequire(import.meta.url)("playwright")[engine].launch()
try {
  const server = await serve(resolve(process.argv[2]))
  try {
    const page = await browser.newPage({ hasTouch: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } })
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(server.url + "plain/profile.html")
    await page.getByText("Ready for 10000 orders per report").waitFor()
    await page.evaluate(() => {
      const status = document.querySelector("[role=status]")
      window.steps = []
      new MutationObserver(() => window.steps.push(status.textContent)).observe(status, { childList: true })
    })
    await page.getByRole("button", { name: "Start six replacements" }).tap()
    await page.getByText("Finished six replacements · 0 canvases · 2× density").waitFor({ timeout: 60000 })
    const expected = ["Live revision 1 · 3 canvases · 2× density"]
    for (let i = 1; i <= 6; i++) {
      expected.push("Staging replacement " + i + " · 6 canvases · 2× density",
        "Live revision " + (i + 1) + " · 3 canvases · 2× density")
    }
    expected.push("Finished six replacements · 0 canvases · 2× density")
    assert.deepEqual(await page.evaluate(() => window.steps), expected)
    assert.equal(await page.locator("main section").count(), 0)
    assert.deepEqual(errors, [])
    console.log(engine, "verified 15 profile stages at double density")
  } finally { await server.close() }
} finally { await browser.close() }
