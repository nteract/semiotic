import { Component, computed, signal } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
import { BumpChart, Histogram, Heatmap, Waterfall } from "@semiotic-experiment/scatter-angular/charts"
import { ConnectedScatterplot, Line } from "@semiotic-experiment/scatter-angular/line"
import { Scatterplot } from "@semiotic-experiment/scatter-angular/scatterplot"
import { ChartHandlesByKind, chosen, connectedPoint, coordinates, histogram, heatmap, ranked, ranks, readings, replaced } from "./readings"

export const appConfig = { providers: [provideClientHydration()] }

@Component({
  standalone: true,
  selector: "trips-app",
  imports: [BumpChart, Histogram, Heatmap, Waterfall, Line, ConnectedScatterplot, Scatterplot],
  template: `
    <main>
      <h1>Chart updates</h1>
      <button (click)="visible.set(!visible())">{{ visible() ? "Hide charts" : "Show charts" }}</button>
      <button (click)="push()">Push reading</button>
      <button (click)="replace()">Replace readings</button>
      <button (click)="renderer.set(renderer() === 'svg' ? undefined : 'svg')">Switch renderer</button>
      <output>{{ revisions() }}</output><p>Mounted {{ ready() }}</p><p data-chosen>{{ chose() }}</p>
      @if (visible()) {
        <semiotic-histogram [renderer]="renderer()" [data]="rows()" [request]="histogram()" (chartChange)="charts.changed('histogram', $event)" />
        <semiotic-heatmap [renderer]="renderer()" [data]="rows()" [request]="heatmap()" (chartChange)="charts.changed('heatmap', $event)" />
        <semiotic-line [renderer]="renderer()" [data]="rows()" [request]="coordinates()" (chartChange)="charts.changed('line', $event)" />
        <semiotic-connected-scatterplot [renderer]="renderer()" [data]="path()" (chartChange)="charts.connected($event)" />
        <semiotic-scatterplot [renderer]="renderer()" [data]="rows()" [request]="coordinates()" (chartChange)="charts.changed('scatterplot', $event)" />
        <semiotic-waterfall [renderer]="renderer()" [data]="rows()" (chartChange)="charts.changed('waterfall', $event)" />
        <semiotic-bump [data]="ranks" [request]="ranked()" [tooltip]="words" (chartState)="chose.set(chosen($event))" />
      }
    </main>`
})
export class App {
  readonly ready = signal(0)
  readonly charts = new ChartHandlesByKind(value => this.ready.set(value))
  async push() { this.revisions.set(await this.charts.push()) }
  readonly visible = signal(true)
  readonly revisions = signal("")
  readonly renderer = signal<"svg" | "canvas" | undefined>(undefined)
  readonly rows = signal(readings)
  readonly coordinates = signal(coordinates)
  readonly path = computed(() => this.rows().map(connectedPoint))
  readonly histogram = signal(histogram)
  readonly heatmap = signal(heatmap)
  readonly ranks = ranks
  readonly ranked = signal(ranked)
  readonly chose = signal("none")
  readonly chosen = chosen
  readonly words = (reading: { text: string }) => "Reading: " + reading.text
  /** New rows, and requests that say the same thing in new objects. The charts stay mounted. */
  replace() {
    this.rows.set(replaced)
    this.coordinates.set({ ...coordinates })
    this.histogram.set({ ...histogram })
    this.heatmap.set({ ...heatmap })
    this.ranked.set({ ...ranked })
  }
}
