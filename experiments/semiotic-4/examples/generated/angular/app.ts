import { Component, signal } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
import { GeneratedChartComponent as Line } from "./line/generated-chart.component"
import { GeneratedChartComponent as Bar } from "./bar/generated-chart.component"
import { GeneratedChartComponent as Scatter } from "./scatter/generated-chart.component"
import { updated, tripFeed } from "./updated"

export const appConfig = { providers: [provideClientHydration()] }

@Component({
  standalone: true, selector: "trips-app", imports: [Line, Bar, Scatter],
  template: `
    <main>
      <h1>Generated Angular charts</h1>
      <button (click)="feed.push()" [disabled]="!mounted()">Push sample</button>
      <button (click)="revised.set(!revised())">{{ revised() ? "Restore data" : "Update data" }}</button>
      <button (click)="mounted.set(!mounted())">{{ mounted() ? "Unmount charts" : "Mount charts" }}</button>
      @if (mounted()) {
        <section id="line"><h2>Line</h2><semiotic-generated-line (chartChange)="feed.line($event)" [request]="revised() ? updated.line : undefined" /></section>
        <section id="bar"><h2>Bar</h2><semiotic-generated-bar (chartChange)="feed.bar($event)" [request]="revised() ? updated.bar : undefined" /></section>
        <section id="scatter"><h2>Scatter</h2><semiotic-generated-scatter (chartChange)="feed.scatter($event)" [request]="revised() ? updated.scatter : undefined" /></section>
      }
    </main>
  `
})
export class App {
  protected readonly revised = signal(false)
  protected readonly mounted = signal(true)
  protected readonly feed = tripFeed()
  protected readonly updated = updated
}
