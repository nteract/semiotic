import { fillPatternSVGEngine } from "../stream/fillPattern/svgEngine"
import { installFillPatternSVGEngine } from "../stream/fillPattern/runtime"

/**
 * Make fill patterns available to a static render. The browser loads the
 * engine on first use and repaints; a server render is one synchronous pass
 * with no second paint, so it installs the engine before serializing a scene.
 */
export function ensureServerFillPatterns(): void {
  installFillPatternSVGEngine(fillPatternSVGEngine)
}
