import frame from "./fallback.json"

export function NativeFallback() {
  return <figure>
    <img src={frame.image} alt={frame.title} style={{ maxWidth: "100%", height: "auto" }} />
    <table><caption>{frame.title}</caption>
      <thead><tr>{frame.columns.map((column, i) => <th key={i} scope="col">{column}</th>)}</tr></thead>
      <tbody>{(frame.rows as string[][]).map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </figure>
}
