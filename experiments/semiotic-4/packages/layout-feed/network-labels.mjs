/** Hierarchies may arrive in any order. Only walk parents in an admitted scene. */
export function depthColors(nodes) {
  const parents = new Map(nodes.map(node => [node.id, node.parent]))
  const depths = new Map()
  function level(id) {
    if (id == null) return -1
    if (!depths.has(id)) depths.set(id, level(parents.get(id)) + 1)
    return depths.get(id)
  }
  return (id, look) => {
    const colors = look.theme?.colors.categorical ?? ["#267582", "#c06130", "#7655a6", "#317747"]
    return colors[level(id) % colors.length]
  }
}

export function checkLabels(nodeLabels, colorByDepth = false) {
  if (typeof nodeLabels !== "boolean") throw TypeError("Expected nodeLabels to be a boolean")
  if (typeof colorByDepth !== "boolean") throw TypeError("Expected colorByDepth to be a boolean")
}

/** Shared with delivery.rs for the 12px sans-serif labels. Give wide letters
 * and non-ASCII glyphs room even when the renderer has no font metrics. */
export function nodeLabelWidth(text, context, leaf = false) {
  let width = 0
  for (const c of text) width += c > "\x7f" ? 16 : "MW@%".includes(c) ? 12 :
    leaf ? 7 : (c >= "A" && c <= "Z") || "mw&".includes(c) ? 10 : 8
  // A leaf has four pixels of padding on each side. Allow the actual font
  // to use half that padding before dropping an otherwise legible name.
  return context ? Math.max(width, context.measureText(text).width - (leaf ? 4 : 0)) : width
}

/** Use the same conservative label boxes as the snapshot. Keep every name
 * in the reading and table even when it has no room in the plot. */
export function drawNodeLabels(context, look, marks, name, width, height) {
  const nodes = [], occupied = []
  const packed = name === "circlePack"
  const enclosing = packed && new Set(marks.map(node => node.parent))
  for (const [index, node] of marks.entries()) {
    if (node.kind === "link") continue
    nodes.push(node)
    if (packed) continue
    const radius = look.style(index)?.radius ?? node.r
    occupied.push({ x: node.x, y: node.y, w: node.box ? node.box.width / 2 : radius,
      h: node.box ? node.box.height / 2 : radius })
  }
  context.save()
  context.font = "12px sans-serif"
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.lineJoin = "round"
  context.lineWidth = 3
  context.fillStyle = look.ink("text", "#182831")
  context.strokeStyle = look.ink("surface", "#ffffff")
  for (const [i, node] of nodes.entries()) {
    const { x, y, label } = node
    const half = nodeLabelWidth(label, context) / 2
    if (packed && (enclosing.has(node.id) || Math.hypot(half + 3, 9) > node.r)) continue
    const { w, h } = occupied[i] ?? { w: 0, h: 0 }
    const dx = half + w + 5, dy = h + 12
    const sides = [[x + dx, y], [x - dx, y]]
    const ends = [[x, y - dy], [x, y + dy]]
    if (x > width / 2) sides.reverse()
    if (y < height / 2) ends.reverse()
    const candidates = packed ? [[x, y]] : w > h || name === "tree" ? [...ends, ...sides] : [...sides, ...ends]
    if (name === "chord") {
      const angle = Math.atan2(y - height / 2, x - width / 2)
      const outer = 165 * Math.min(width / 600, height / 400)
      candidates.unshift([width / 2 + (outer + half + 6) * Math.cos(angle),
        height / 2 + (outer + 18) * Math.sin(angle)])
    }
    for (const [u, v] of candidates) {
      if (u < half + 2 || u + half + 2 > width || v < 9 || v + 9 > height) continue
      if (occupied.some(box => Math.abs(u - box.x) < half + box.w + 3 && Math.abs(v - box.y) < 10 + box.h)) continue
      occupied.push({ x: u, y: v, w: half, h: 7 })
      context.strokeText(label, u, v)
      context.fillText(label, u, v)
      break
    }
  }
  context.restore()
}
