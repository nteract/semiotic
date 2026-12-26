import * as feeds from "@semiotic-experiment/chart-feeds/framework"
import { mountChart, mountLine, mountConnectedScatterplot } from "@semiotic-experiment/static-host"
import { mountScatterplot } from "@semiotic-experiment/scatter-host"

const other = { mountChart, mountLine, mountConnectedScatterplot, mountScatterplot }

export function chartMount(spec) {
  return other[spec.mount] ?? feeds[spec.mount]
}
