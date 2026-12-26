import assert from "node:assert/strict"
import { expect } from "@playwright/test"

export async function verifyFerries(page) {
  const original = page.viewportSize()
  await page.goto("/v4/examples/the-ferry-paradox")
  const story = page.locator(".fry-story")
  const panel = story.locator(".fry-plot")
  const tip = panel.getByRole("tooltip")
  const mark = id => panel.locator('[data-reading="' + id + '"]')
  const step = i => story.locator(".fry-visits button").nth(i).click()
  const person = i => story.locator(".fry-people button").nth(i).click()
  const action = text => story.getByRole("button", { name: text }).click()

  async function hover(id, text) {
    await page.mouse.move(1, 1)
    const target = mark(id).locator("[data-ink]")
    const point = await target.evaluate(async el => {
      el.scrollIntoView({ block: "center", behavior: "instant" })
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const box = el.getBoundingClientRect()
      if (el.tagName === "line") {
        // Gull's vertical share guide crosses Tern's modeled line.
        const guide = el.x1.baseVal.value === el.x2.baseVal.value
        const p = el.getPointAtLength(el.getTotalLength() * (guide ? 0.75 : 0.4))
        const xy = p.matrixTransform(el.getScreenCTM())
        return { x: xy.x, y: xy.y }
      }
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    })
    await page.mouse.move(point.x, point.y)
    await expect(tip).toBeVisible()
    await expect(tip).toHaveText(text)
    const box = await tip.boundingBox()
    const { width, height } = page.viewportSize()
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1)
    assert.ok(point.y < box.y || point.y > box.y + box.height ||
      point.x < box.x || point.x > box.x + box.width, "Tooltip covers " + id)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
  }

  async function panels() {
    await expect(panel.locator("[data-reading]")).toHaveCount(10)
    await expect(panel.locator("[data-icon-key]").first()).toContainText("one trip")
    assert.equal(await panel.locator("[data-unit], [data-icon-key] path").evaluateAll(nodes =>
      new Set(nodes.map(node => node.getAttribute("d"))).size), 1)
    await expect(panel.locator("[data-unit]")).toHaveCount(300)
    for (const [id, total, success] of [["Gull-share0", 80, 48], ["Gull-share1", 20, 19],
      ["Tern-share0", 40, 20], ["Tern-share1", 160, 136]]) {
      const trips = mark(id).locator("..")
      await expect(trips.locator("[data-unit]")).toHaveCount(total)
      await expect(trips.locator('[data-unit="on-time"]')).toHaveCount(success)
    }
    for (const [g, share] of [["Gull", 0.2], ["Tern", 0.8]]) {
      const width = i => mark(g + "-share" + i).locator("[data-ink]").evaluate(el => el.getBBox().width)
      const sea = await width(0), port = await width(1)
      assert.ok(Math.abs(port / (sea + port) - share) < 0.0001)
    }
    const separated = await panel.evaluate(el => {
      const texts = [...el.querySelectorAll("text")].map(node => node.getBoundingClientRect())
      return texts.every((a, i) => texts.slice(i + 1).every(b =>
        a.right <= b.left || a.bottom <= b.top || b.right <= a.left || b.bottom <= a.top))
    })
    assert.ok(separated, "Ferry view labels collide")
  }

  const observed = "Gull · All routes · 67 of 100 on time · 67%"
  const line = "Gull · 60% at sea to 95% in port · fixed route rates"
  await panels()
  await hover("Gull-overall", observed)
  await hover("Tern-share1", "Tern · Port · 160 of 200 trips · 80% · 136 on time")
  const lastPointer = await mark("Tern-share1").elementHandle()
  await mark("Gull-rate0").focus()
  // Firefox delivers a delayed pointerout when keyboard focus scrolls a
  // different mark into view. Exercise that order on every engine.
  await lastPointer.dispatchEvent("pointerout", { pointerType: "mouse" })
  await expect(mark("Gull-share0")).toHaveAttribute("data-linked", "true")
  await expect(mark("Gull-share1")).not.toHaveAttribute("data-linked", "true")
  await expect(mark("Tern-rate0")).not.toHaveAttribute("data-linked", "true")
  await page.keyboard.press("Escape")
  await expect(panel.locator("[data-linked]")).toHaveCount(0)
  await mark("Gull-rate0").press("Enter")
  await expect(story.locator("figcaption")).toContainText("Gull · 67% on time")
  await expect(panel.locator('[aria-pressed="true"]')).toHaveCount(5)
  await action("Try it in one chart")
  await expect(mark("Gull-overall")).toHaveAttribute("data-role", "annotation")
  await expect(mark("Gull-overall")).toHaveAttribute("aria-pressed", "true")
  await hover("Gull-overall", observed)
  await hover("Gull-line", line)
  await hover("Tern-rate1", "Tern · Port · 136 of 160 on time · 85%")
  await hover("Gull-share1", "Gull · Port · 20 of 100 trips · 20%")
  const slider = story.getByRole("slider")
  for (const [p, a, b] of [[0, 60, 50], [20, 67, 57], [50, 77.5, 67.5], [80, 88, 78], [100, 95, 85]]) {
    await slider.fill(String(p))
    await expect(story.locator(".fry-Gull")).toHaveText("Gull " + a + "%")
    await expect(story.locator(".fry-Tern")).toHaveText("Tern " + b + "%")
  }
  await action(/^Tern$/)
  await expect(story.getByRole("status")).toContainText("Compare the two rings")
  await action(/^Gull$/)
  await action("Use this skill")
  await expect(story.locator(".fry-why")).toContainText("80 points")
  await expect(story.locator(".fry-heading")).toContainText("Recommendation · 1 chart")
  await page.setViewportSize({ width: 390, height: 840 })
  await hover("Gull-line", line)
  await hover("Gull-overall", observed)
  await action("Unfold into three")
  await panels()
  await hover("Gull-rate0", "Gull · Open sea · 48 of 80 on time · 60%")
  await hover("Gull-share0", "Gull · Open sea · 80 of 100 trips · 80% · 48 on time")
  await person(1)
  await step(0)
  await hover("Tern-late", "Tern · All routes · 44 late trips")
  await person(2)
  await expect(story.locator(".fry-heading")).toContainText("Gull wins twice")
  await step(3)
  await expect(story.locator(".fry-heading")).toContainText("Gull wins both")
  await page.locator(".fry-book summary").click()
  await expect(page.locator(".fry-book tbody tr")).toHaveCount(8)
  await page.locator(".fry-book button").last().click()
  await expect(page.locator(".fry-book tbody tr")).toHaveCount(4)
  await expect(story.locator(".fry-heading")).toContainText("Gull wins both")
  await page.locator(".fry-matrix tbody button").nth(1).click()
  await expect(story.locator(".fry-why")).toContainText("70 points")
  const pair = page.locator(".fry-pair button")
  await expect(pair.first()).toContainText("Needs 8 out of 10")
  await expect(pair.last()).toContainText("Needs 7 out of 10")
  await pair.first().click()
  await expect(page.locator(".fry-turn [role=status]")).toContainText("uses separate charts")
  await expect(pair.first()).toBeInViewport()
  await expect(page.locator(".fry-current")).toContainText("By route · 40 points")
  await expect(story.locator(".fry-why")).toContainText("By route wins with 40")
  await pair.last().click()
  await expect(pair.last()).toBeInViewport()
  await expect(page.locator(".fry-current")).toContainText("The reversal · 50 points")
  await expect(story.locator(".fry-why")).toContainText("The reversal wins with 50")
  await page.getByRole("button", { name: "Reset visit" }).click()
  await page.getByLabel("Read a weighted average line").check()
  await expect(story.locator(".fry-why")).toContainText("80 points")
  await page.getByLabel("Already knows the reversal").check()
  await expect(story.locator(".fry-heading")).toContainText("Gull wins both")
  await page.getByLabel("Effort limit").fill("0")
  await expect(story.locator(".fry-heading")).toContainText("Stay with the logbook")
  await expect(page.locator(".fry-current")).toBeInViewport()
  await expect(page.locator(".fry-current")).toContainText("Keep the logbook")
  await page.getByRole("button", { name: "Reset visit" }).click()
  await page.setViewportSize({ width: 320, height: 720 })
  await panels()
  await hover("Gull-overall", observed)
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.setViewportSize(original)
  await page.locator(".fry-end").getByText("Use the model with another table").click()
  await expect(page.locator("h1").first()).toContainText("Recommending an insight")
}
