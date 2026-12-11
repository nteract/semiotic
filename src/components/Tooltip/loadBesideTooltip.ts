import { lazyEngine } from "../stream/lazyEngine"

/** Load the optional viewport and margin calculations once per package instance. */
export const besideTooltip = /* @__PURE__ */ lazyEngine(() =>
  import("./besideTooltipPlacement").then(module => module.besidePlacement)
)
