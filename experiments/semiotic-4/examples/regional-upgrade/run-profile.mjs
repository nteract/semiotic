import { parameters, stage } from "./profile.mjs"

const start = document.querySelector("button")
const status = document.querySelector("[role=status]")
const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
async function sample(message, expected) {
  await paint()
  const canvases = document.querySelectorAll("main canvas")
  if (canvases.length !== expected) throw Error("Unexpected canvas count")
  status.textContent = message + " · " + canvases.length + " canvases · " + devicePixelRatio + "× density"
  await paint()
}

start.onclick = async () => {
  start.disabled = true
  window.reports = []
  try {
    for (let revision = 1; revision <= parameters.replacements + 1; revision++) {
      await stage({ ...parameters, revision })
      if (revision > 1) {
        await sample("Staging replacement " + (revision - 1), 6)
        window.reports.shift()()
      }
      await sample("Live revision " + revision, 3)
    }
    window.reports.shift()()
    await sample("Finished six replacements", 0)
  } catch (error) {
    status.textContent = "Measurement incomplete. Reload before trying again."
    console.error(error)
  }
}

try {
  window.staticHost = await import("@semiotic/static-host")
  window.scatterHost = await import("@semiotic/scatter-host")
  status.textContent = "Ready for " + parameters.count + " orders per report"
  start.disabled = false
} catch (error) {
  status.textContent = "Chart packages unavailable. Check the server and reload."
  console.error(error)
}
