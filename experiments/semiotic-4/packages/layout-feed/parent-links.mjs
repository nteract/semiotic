/**
 * Follow a hierarchy from its nodes. The parent comes first, then the
 * children in the order they are drawn, so L and N lead down the tree.
 *
 * `drawn()` lists the marks and `relationships(id)` is the mounted chart's
 * own index. A link is read beside the node at its other end.
 */
export function parentLinks({ drawn, relationships }) {
  const nodeOf = id => drawn().find(node => node.id === id)
  return {
    relations(id) {
      const family = relationships(id)
      if (!family) return
      const parent = family.ancestors.at(-1)
      return { kind: "node", id, links: [
        ...(parent === undefined ? [] : [{ id, source: parent, target: id }]),
        ...family.children.map(child => ({ id: child, source: id, target: child }))
      ] }
    },
    read(link, from, reading) {
      const other = nodeOf(link.source === from ? link.target : link.source)
      if (!other) return
      const text = (other.id === link.source ? "Parent: " : "Child: ") + reading(other)
      return { text, box: { left: other.x - other.r, top: other.y - other.r, width: 2 * other.r, height: 2 * other.r } }
    }
  }
}

/** Bring one branch forward, with the two nodes it joins in front of it. */
export function paintBranch(context, link, nodes, look, stroke, disk, cursor, path) {
  const ends = [link.source, link.target].map(id => nodes.findIndex(node => node.id === id))
  if (ends.includes(-1)) return
  const [a, b] = ends.map(index => nodes[index])
  if (!path) {
    context.beginPath()
    context.moveTo(a.x, a.y)
    context.lineTo(b.x, b.y)
  }
  context.strokeStyle = look.ink("cursor", stroke)
  context.lineWidth = look.sizes.edge + 2
  if (path) context.stroke(path)
  else context.stroke()
  for (const index of ends) disk(context, index, look, index === cursor && "cursor")
}
