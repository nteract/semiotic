import { mountLine, type LineRequest, type MountedLine } from "@semiotic-experiment/static-host"
import { bindMount } from "./attachment.mjs"
import type { MountInputs } from "./framework-types.js"
import { Component } from "@angular/core"
import { OrdinaryChart } from "./ordinary.js"

export type LineInputs = MountInputs<LineRequest, NonNullable<Parameters<typeof mountLine>[2]>>
@Component({ selector: "semiotic-line", standalone: true, template: '<div #host data-semiotic-chart="line"></div>' })
export class Line extends OrdinaryChart<LineInputs, MountedLine> {
  protected readonly attach = bindMount(mountLine)
}
