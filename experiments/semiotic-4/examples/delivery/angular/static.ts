import { Component } from "@angular/core"
import { provideClientHydration } from "@angular/platform-browser"
import { GeneratedChartComponent as Line } from "./line/generated-chart.component"
import { GeneratedChartComponent as Bar } from "./bar/generated-chart.component"
import { GeneratedChartComponent as Scatter } from "./scatter/generated-chart.component"

export const appConfig = { providers: [provideClientHydration()] }
@Component({ standalone: true, selector: "trips-app", imports: [Line, Bar, Scatter],
  template: `<main><h1>Static charts</h1><section id="line"><semiotic-generated-static-line /></section>
    <section id="bar"><semiotic-generated-static-bar /></section><section id="scatter"><semiotic-generated-static-scatter /></section></main>` })
export class App {}
