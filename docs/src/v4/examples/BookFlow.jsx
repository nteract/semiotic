import React from "react"
import { StackFlow } from "@semiotic-experiment/scatter-react/presentation"
import { labels, routes } from "../../../../experiments/semiotic-4/examples/book-returns.mjs"

const branches = prefix => [
  { id: prefix + "H", label: "Hill", color: "#10736c" },
  { id: prefix + "R", label: "River", color: "#be562b" }
]

export default function BookFlow({ marks, flows, selected, select, note }) {
  return <StackFlow className="stk-plot"
    title={flows ? "Book routes by borrowing and return branch" : "Books borrowed and returned by branch"}
    sources={branches("out")} targets={branches("in")} headings={["Borrowed", "Returned"]}
    links={routes.map(id => ({
      id, source: "out" + id[0].toUpperCase(), target: "in" + id[1].toUpperCase(), value: marks.get(id).value
    }))}
    describe={(id, n) => labels[id] + " · " + n + (n === 1 ? " book" : " books")}
    selected={selected} onSelect={select}
    compare={flows ? undefined : { source: "outH", target: "inH", label: delta => <>
      <text x="250" y="95" fontSize="38" fontFamily="Georgia, serif">{delta}</text>
      <text x="250" y="119" fontSize="16">short at Hill</text>
      <text x="250" y="222" fontSize="19" fontWeight="700">How many books</text>
      <text x="250" y="245" fontSize="19" fontWeight="700">changed branches?</text>
    </> }}>
    {note && <div className="stk-stamp">Recorded · {labels[note]} <strong>{marks.get(note).value}</strong></div>}
  </StackFlow>
}
