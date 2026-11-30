import { GeneratedChart as Line } from "./line/GeneratedChart"
import { GeneratedChart as Bar } from "./bar/GeneratedChart"
import { GeneratedChart as Scatter } from "./scatter/GeneratedChart"

export function App() {
  return <main><h1>Static charts</h1>
    <section id="line"><Line /></section><section id="bar"><Bar /></section><section id="scatter"><Scatter /></section>
  </main>
}
