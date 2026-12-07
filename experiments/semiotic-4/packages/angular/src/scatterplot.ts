import { mountScatterplot, type ScatterplotRequest, type MountedScatterplot } from "@semiotic-experiment/scatter-host"
import { bindRenderedMount } from "./framework-data.js"
import type { MountInputs } from "./framework-types.js"
import { Component, input } from "@angular/core"
import { OrdinaryChart } from "./ordinary.js"

export type ScatterplotInputs = MountInputs<ScatterplotRequest, NonNullable<Parameters<typeof mountScatterplot>[2]>>
@Component({ selector: "semiotic-scatterplot", standalone: true, template: '<div #host data-semiotic-chart="scatterplot"></div>' })
export class Scatterplot extends OrdinaryChart<ScatterplotInputs, MountedScatterplot> {
  override readonly renderer = input<ScatterplotInputs["renderer"]>()
  protected readonly attach = bindRenderedMount(mountScatterplot)
}
