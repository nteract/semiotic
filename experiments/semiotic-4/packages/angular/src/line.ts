import {
  mountLine, type LineRequest, type MountedLine,
  mountConnectedScatterplot, type ConnectedScatterRequest, type MountedConnectedScatterplot
} from "@semiotic-experiment/static-host"
import { bindRenderedMount } from "./framework-data.js"
import type { ChartAttachment, MountInputs } from "./framework-types.js"
import { Component, input } from "@angular/core"
import { OrdinaryChart } from "./ordinary.js"

export type LineInputs = MountInputs<LineRequest, NonNullable<Parameters<typeof mountLine>[2]>>
@Component({ selector: "semiotic-line", standalone: true, template: '<div #host data-semiotic-chart="line"></div>' })
export class Line extends OrdinaryChart<LineInputs, MountedLine> {
  override readonly renderer = input<LineInputs["renderer"]>()
  protected readonly attach: ChartAttachment<LineInputs, MountedLine> = bindRenderedMount(mountLine)
}

export type ConnectedScatterInputs = MountInputs<ConnectedScatterRequest, NonNullable<Parameters<typeof mountConnectedScatterplot>[2]>>
@Component({ selector: "semiotic-connected-scatterplot", standalone: true, template: '<div #host data-semiotic-chart="connected-scatterplot"></div>' })
export class ConnectedScatterplot extends OrdinaryChart<ConnectedScatterInputs, MountedConnectedScatterplot> {
  override readonly renderer = input<ConnectedScatterInputs["renderer"]>()
  protected readonly attach = bindRenderedMount(mountConnectedScatterplot)
}
