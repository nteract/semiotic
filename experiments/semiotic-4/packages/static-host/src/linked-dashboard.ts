import { createLinkedDashboard as create, type LinkedDashboardOptions } from "@semiotic-experiment/host-core/core/linked-dashboard.js"
import { linkViews, type LinkOptions } from "./link-charts.js"

export type { GridLayout, GridPanel, LinkedDashboardOptions } from "@semiotic-experiment/host-core/core/linked-dashboard.js"

/**
 * Own the contents of one dashboard container. Build fresh chart mounts in
 * the detached root and register each with keep as soon as it is created.
 * A failed build or link leaves the previous mounts and checkpoints live.
 */
export function createLinkedDashboard(container: HTMLElement, options: LinkedDashboardOptions = {}) {
  return create<LinkOptions>(container, options, linkViews)
}
