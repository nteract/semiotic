/**
 * Travel a network along its links. L steps through the links of a node and
 * Shift+L steps back. N crosses the link to the node at its other end, and
 * Shift+N returns to the node the reader set out from.
 *
 * `relations(id)` says what a reading stands for, as the semantic page does.
 * `readings()` lists the marks, `reach(id)` returns a mark's index once it can
 * take the cursor or -1, and `go(index, text)` moves there and says so.
 *
 * On a chart whose links are not readings, the cursor waits on the node.
 * `follow(link, node, text)` then shows and says one of its links, or returns
 * false, and `followed()` is the link it is showing now.
 */
export function linkKeys({ relations, readings, reach, name, go, say, follow, followed = () => undefined }) {
  // Kept by source ID, so a new layout or a moved node does not lose the way.
  let trail, index
  /** Readings by the record they stand for. A record may be drawn in parts. */
  function marksOf(kind, id) {
    if (!index) {
      index = new Map()
      for (const mark of readings()) {
        const relation = relations(mark.id)
        const record = relation?.kind === "link" ? relation.link.id : relation?.kind === "node" ? relation.id : undefined
        if (record === undefined) continue
        const key = relation.kind + ":" + record
        if (!index.has(key)) index.set(key, [])
        index.get(key).push(mark)
      }
    }
    return index.get(kind + ":" + id) ?? []
  }
  function arrive(kind, id) {
    for (const mark of marksOf(kind, id)) {
      const at = reach(mark.id)
      if (at >= 0) return at
    }
    return -1
  }
  const touches = (link, node) => link.source === node || link.target === node
  function step(relation, back) {
    const node = relation.kind === "node" ? relation.id : near(relation.link)
    const [mark] = marksOf("node", node)
    const links = mark ? relations(mark.id).links : []
    const called = mark ? name(mark) : node
    if (!links.length) return say(called + " has no links")
    // Carry on from the link the reader is on, or came in by.
    const from = links.findIndex(link => link.id === (relation.kind === "link" ? relation.link.id : trail?.link))
    for (let i = 1; i <= links.length; i++) {
      const next = back ? (from < 0 ? links.length : from) - i : from + i
      const place = (next + links.length * 2) % links.length, link = links[place]
      const text = "Link " + (place + 1) + " of " + links.length + " at " + called
      if (follow) {
        if (!follow(link, node, text)) continue
        trail = { node, link: link.id }
        return
      }
      const at = arrive("link", link.id)
      if (at < 0) continue
      trail = { node, link: link.id }
      return go(at, text)
    }
    say("The links of " + called + " are not shown")
  }
  /** The end a reader came from. A link reached another way is read from its source. */
  function near(link) {
    return trail?.link === link.id && touches(link, trail.node) ? trail.node : link.source
  }
  function cross(relation, back) {
    let link, node
    if (relation.kind === "link") {
      link = relation.link
      node = near(link)
      if (!back) node = node === link.source ? link.target : link.source
    } else {
      link = relation.links.find(link => link.id === trail?.link)
      if (!link) return say("Press L to choose a link first")
      node = link.source === relation.id ? link.target : link.source
    }
    const at = arrive("node", node)
    if (at < 0) return say("The node at that end is not shown")
    trail = { node, link: link.id }
    go(at)
  }
  return {
    /** The marks were replaced. The way travelled is kept. */
    changed() { index = undefined },
    /** The reader went somewhere without following a link. */
    left() { trail = undefined },
    /** Whether this key was one of these, from the mark the cursor is on. */
    press(event, mark) {
      if (!mark || event.altKey || event.ctrlKey || event.metaKey) return false
      const key = event.key.toLowerCase()
      if (key !== "l" && key !== "n") return false
      const link = followed()
      const relation = link ? { kind: "link", link } : relations(mark.id)
      if (relation?.kind !== "node" && relation?.kind !== "link") return false
      if (key === "l") step(relation, event.shiftKey)
      else cross(relation, event.shiftKey)
      return true
    }
  }
}
