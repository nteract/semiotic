import { mountSnapshot } from "../packages/snapshot/dist/snapshot/src/index.js"

const root = document.getElementById("chart")!
const data = document.getElementById("artifact")!.textContent!.trim()
const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
mountSnapshot(root, bytes).catch(() => {
  root.setAttribute("role", "alert")
  root.textContent = "This chart snapshot could not be verified."
})
