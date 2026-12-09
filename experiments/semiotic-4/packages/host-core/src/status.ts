import { errorText } from "./errors.js"

/**
 * The line of text a host shows while a chart loads and when it cannot be
 * drawn. It is a polite `status` while loading and an `alert` on failure, so
 * a screen reader hears a failure without being interrupted by progress.
 */
export function statusRegion(doc: Document, tag: "p" | "div" | "span" = "p") {
  const element = doc.createElement(tag)
  element.setAttribute("role", "status")
  return {
    element,
    say(text: string) {
      element.setAttribute("role", "status")
      if (element.textContent !== text) element.textContent = text
    },
    /** `lead` says what is unavailable; the error's own message follows it. */
    fail(lead: string, error: unknown) {
      element.setAttribute("role", "alert")
      element.textContent = lead + " " + errorText(error)
    },
    clear() {
      element.setAttribute("role", "status")
      element.textContent = ""
    }
  }
}
