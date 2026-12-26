import React from "react"
import { DataTable, TableBar } from "@semiotic-experiment/scatter-react/presentation"
import { days } from "./examples/choice.js"
import { Link } from "./routing.jsx"

const sample = `import { DataTable, TableBar } from "@semiotic-experiment/scatter-react/presentation"

<DataTable caption="Daily bike trips" data={days} rowKey={d => d.day}
  columns={[
    { label: "Day", value: d => d.day, summary: false },
    { label: "°C", value: d => d.temperature, summary: "histogram" },
    { label: "Trips", value: d => d.rides, summary: "line",
      render: d => <TableBar value={d.rides} max={300} /> }
  ]} />`

export default function TableArticle() {
  return <article className="handbook-article">
    <div className="hb-crumb"><Link to="/catalog/charts">Chart library</Link> / Text and Values</div>
    <h1>Data Table</h1>
    <p>Use a table when readers need exact values and a way to compare them. Sort by trips to find the quietest day. Open the small chart under Trips to read the trend in the original day order.</p>
    <div className="hb-table-demo">
      <DataTable caption="Daily bike trips" data={days} rowKey={d => d.day}
        columns={[
          { label: "Day", value: d => d.day, summary: false },
          { label: "°C", value: d => d.temperature, summary: "histogram" },
          { label: "Trips", value: d => d.rides, summary: "line",
            render: d => <TableBar value={d.rides} max={300} /> }
        ]} />
    </div>
    <h2>Build a table</h2>
    <p>This React preview uses the experimental adapter and its shared host core. Give each row a stable key and each column a distinct label. Here the first row is <code>{JSON.stringify(days[0])}</code>.</p>
    <pre><code>{sample}</code></pre>
    <p>The value controls sorting and the summary. Use <code>render</code> to display a bar, a link or a custom cell. Choose a histogram for a distribution, a line for an ordered series, or frequency for categories. Use <code>summary: false</code> to skip a column. Sorting cycles through ascending, descending and source order.</p>
    <h2>Style and accessibility</h2>
    <p>Set <code>disclosure="View data table"</code> to start collapsed. Style the disclosure with <code>[data-semiotic-disclosure] summary</code> and the table with <code>[data-semiotic-table]</code>. Set <code>--semiotic-table-text</code>, <code>--semiotic-table-background</code> and <code>--semiotic-table-accent</code> on a parent to share a theme.</p>
    <p>Tab to a summary and press Enter to read its values. Escape returns to the header. In a paged chart, the summary covers only the visible page.</p>
    <p><Link to="/v4/examples/chart-choice">Explore the bike trips</Link> or <Link to="/v4/reference/record-views">compare groups using connected dots</Link>.</p>
  </article>
}
