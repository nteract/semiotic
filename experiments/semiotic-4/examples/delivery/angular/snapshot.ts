import { Component, signal } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
import { GeneratedChartComponent as Chart } from "./scatter/generated-chart.component"
import original from "./scatter/delivery.json"
import revised from "./revised.json"

export const appConfig = { providers: [provideClientHydration()] }
@Component({ standalone: true, selector: "trips-app", imports: [Chart],
  template: `<main><h1>Snapshot scatterplot</h1>
    <button (click)="mounted.set(!mounted())">{{ mounted() ? "Unmount" : "Mount" }}</button>
    <button (click)="change()">Change artifact</button>
    <button (click)="url.set('missing.json')">Try missing artifact</button>
    <button (click)="renderer.set(renderer() === 'svg' ? undefined : 'svg')">Switch renderer</button>
    <output aria-label="Selected record">{{ selected() ?? "None" }}</output>
    <section id="snapshot">@if (mounted()) { <semiotic-generated-snapshot [renderer]="renderer()" [artifactUrl]="url()" (chartChange)="selected.set($event.selected)" /> }</section>
  </main>` })
export class App {
  protected readonly renderer = signal<"svg" | "canvas" | undefined>(undefined)
  protected readonly mounted = signal(true)
  protected readonly url = signal(original.asset)
  protected readonly selected = signal<number | null>(null)
  protected change() { this.url.set(this.url() === original.asset ? revised.asset : original.asset) }
}
