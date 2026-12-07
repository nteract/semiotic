import { mountLine, type LineRequest, type MountedLine } from "@semiotic-experiment/static-host"
import { bindRenderedMount } from "./framework-data.js"
import type { MountInputs } from "./framework-types.js"
import { Component, input } from "@angular/core"
import { OrdinaryChart } from "./ordinary.js"

export type LineInputs = MountInputs<LineRequest, NonNullable<Parameters<typeof mountLine>[2]>>
@Component({ selector: "semiotic-line", standalone: true, template: '<div #host data-semiotic-chart="line"></div>' })
export class Line extends OrdinaryChart<LineInputs, MountedLine> {
  override readonly renderer = input<LineInputs["renderer"]>()
  protected readonly attach = bindRenderedMount(mountLine)
}
