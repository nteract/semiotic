import assert from "node:assert/strict"

// Each fixture has a B node. Hierarchy pushes insert a child of A ahead of B.
export async function checkNetworkCursor(page, assertBeside, addition) {
  const group = page.locator("main [role=group]")
  const canvas = group.locator("canvas")
  const tip = group.getByRole("tooltip")
  const rows = await page.evaluate(() => window.chart.semanticScene().table.rows)
  const selected = rows.find(row => row.id === "B")
  const label = row => row.cells.join(" · ")
  async function focusRow(index) {
    await group.focus()
    await page.keyboard.press("Home")
    for (let i = 0; i < index; i++) await page.keyboard.press("ArrowRight")
  }
  for (const [key, direction] of [["ArrowLeft", "left"], ["ArrowRight", "right"], ["ArrowUp", "up"], ["ArrowDown", "down"]]) {
    for (const row of rows) {
      await focusRow(row.rowIndex)
      await page.keyboard.press("Shift+" + key)
      const target = row.navigation[direction] ?? row.rowIndex
      assert.equal(await tip.innerText(), label(rows[target]), direction + " from " + row.id)
    }
  }

  await focusRow(selected.rowIndex)
  const updated = await page.evaluate(input => {
    window.chart.push(input)
    return window.chart.semanticScene().table.rows.find(row => row.id === "B")
  }, addition)
  if (addition.parent) assert.notEqual(updated.rowIndex, selected.rowIndex, "push exercises selection after a reorder")
  assert.equal(await tip.innerText(), label(updated))
  const narrow = await canvas.boundingBox()
  await page.evaluate(() => { document.querySelector("main").style.width = "600px" })
  await page.waitForFunction(() => document.querySelector("main canvas").getBoundingClientRect().width === 600)
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const wide = await canvas.boundingBox()
  assert.ok(wide.width > narrow.width)
  assertBeside(wide, await tip.boundingBox(), { ...updated.shape, r: updated.shape.radius })

  const nextControl = page.getByRole("textbox", { name: "After chart" })
  await page.evaluate(() => {
    const control = document.createElement("input")
    control.setAttribute("aria-label", "After chart")
    document.querySelector("main").after(control)
  })
  await page.keyboard.press("Tab")
  // The chart's data table opens from the next stop. The page's own control follows it.
  assert.ok(await page.evaluate(() => document.activeElement?.matches("main details > summary")))
  await page.keyboard.press("Tab")
  assert.ok(await nextControl.evaluate(control => control === document.activeElement))
  await tip.waitFor({ state: "hidden" })
  assert.equal(await group.getAttribute("aria-describedby"), null)
  await group.focus()
  await page.keyboard.press("ArrowRight")
  const first = await page.evaluate(() => window.chart.semanticScene().table.rows[0])
  assert.equal(await tip.innerText(), label(first))
  await page.keyboard.press("Escape")
}
