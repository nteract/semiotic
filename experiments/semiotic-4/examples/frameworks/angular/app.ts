import { Component, signal } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
import { Scatterplot } from "@semiotic-experiment/scatter-angular"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import { appendTrip, tripChart, trips } from "./demo"

export const appConfig = { providers: [provideClientHydration()] }

@Component({
  standalone: true, selector: "trips-app", imports: [Scatterplot],
  template: `
    <main>
      <h1>Angular scatterplot</h1>
      <form (submit)="$event.preventDefault()">
        <label>Renderer<select #r [value]="renderer()" (change)="renderer.set(r.value === 'canvas' ? 'canvas' : 'svg')">
          <option value="canvas">Canvas</option><option value="svg">SVG</option></select></label>
        <label>Execution<select #e [value]="execution()" (change)="execution.set(e.value === 'worker' ? 'worker' : 'main')">
          <option value="main">Main thread</option><option value="worker">Worker</option></select></label>
        <button type="button" [disabled]="!chart()" (click)="append()">Add trip</button>
        <button type="button" [disabled]="!chart()" (click)="restore()">Restore trips</button>
        <button type="button" (click)="mounted.set(!mounted())">{{ mounted() ? "Unmount chart" : "Mount chart" }}</button>
      </form>
      <section id="chart">@if (mounted()) {
        <semiotic-scatterplot [request]="request()" [data]="data()" [renderer]="renderer()" [execution]="execution()" [autoResize]="true"
          (chartChange)="chart.set($event)" />
      }</section>
    </main>
  `
})
export class App {
  readonly request = signal(tripChart)
  readonly data = signal(trips)
  /** New rows, and a request that says the same thing in a new object. The chart stays mounted. */
  restore() {
    this.data.set([...trips])
    this.request.set({ ...tripChart })
  }
  readonly mounted = signal(true)
  readonly renderer = signal<"svg" | "canvas">("canvas")
  readonly execution = signal<"main" | "worker">("main")
  readonly chart = signal<FrameworkScatter | null>(null)
  append() {
    const owner = this.chart()
    if (owner) void appendTrip(owner)
  }
}
