import { Component } from "@angular/core"
import frame from "./fallback.json"

@Component({
  standalone: true, selector: "semiotic-native-fallback",
  template: `<figure>
    <img [src]="frame.image" [alt]="frame.title" style="max-width:100%;height:auto">
    <table><caption>{{ frame.title }}</caption>
      <thead><tr>@for (column of frame.columns; track $index) { <th scope="col">{{ column }}</th> }</tr></thead>
      <tbody>@for (row of rows; track $index) { <tr>@for (cell of row; track $index) { <td>{{ cell }}</td> }</tr> }</tbody>
    </table>
  </figure>`
})
export class NativeFallback {
  protected readonly frame = frame
  protected readonly rows: string[][] = frame.rows
}
