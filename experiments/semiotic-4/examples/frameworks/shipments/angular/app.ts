import { Component, computed, signal } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
import { SankeyDiagram, StackedBarChart } from "@semiotic-experiment/scatter-angular/charts"
import { shipments } from "./shipments.mjs"

export const appConfig = { providers: [provideClientHydration()] }

@Component({
  standalone: true,
  selector: "trips-app",
  imports: [SankeyDiagram, StackedBarChart],
  template: `
    <main>
      <header>
        <p>Branch deliveries · Books</p>
        <h1>Where did the books go?</h1>
        <p>Which branch received more? Compare the two versions and trace the change back to a supplier.</p>
        <button (click)="corrected.set(!corrected())">{{ corrected() ? "Undo correction" : "Apply correction" }}</button>
        <output>{{ corrected() ? "Corrected" : "Original" }}</output>
      </header>
      <section><h2>Routes</h2><p>From suppliers on the left to branches on the right. Hover or use the arrow keys.</p>
      <ul aria-label="Route key">
        @for (node of view().key; track node.id) {
          <li [style.border-color]="node.color">{{ node.id }}</li>
        }
      </ul>
      <semiotic-sankey [request]="view().flow" /></section>
      <section><h2>Books by branch</h2><p>Each stack combines both suppliers. Open Chart data to check the counts.</p><semiotic-stacked-bar [request]="view().bars" /></section>
    </main>`
})
export class App {
  readonly corrected = signal(false)
  readonly view = computed(() => shipments(this.corrected()))
}
