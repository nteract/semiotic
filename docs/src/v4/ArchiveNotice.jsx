import React from "react"
import { Link } from "./routing.jsx"

export default function ArchiveNotice() {
  return <article className="handbook-article">
    <h1>This page belongs to the Semiotic 3 archive</h1>
    <p><Link to="/catalog/charts">Browse current charts</Link></p>
  </article>
}
