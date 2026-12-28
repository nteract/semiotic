const blues = ["#bdd7e7", "#6baed6", "#3182bd", "#08519c"]
const oranges = ["#fdd0a2", "#fdae6b", "#e6550d", "#a63603"]
export function likertColor(index, count) {
  const d = 2 * index + 1 - count
  if (!d) return "#b6babe"
  const level = Math.round((Math.abs(d) - (count % 2 ? 2 : 1)) * 3 / Math.max(2, 2 * (Math.floor(count / 2) - 1)))
  return (d < 0 ? oranges : blues)[count < 4 ? 2 : level]
}

export function guides(context, { scene, data, items }, look, family) {
  const { width } = scene
  const text = look.ink("text", "#182831")
  context.save()
  context.font = "13px " + family
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillStyle = context.strokeStyle = text
  const dial = items.find(item => item.mark.role === "reading")
  if (dial) {
    const { center: [x, y], end, outer } = dial.mark
    context.globalAlpha = dial.opacity ?? 1
    const length = outer * .88
    context.lineWidth = 3
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + Math.cos(end) * length, y + Math.sin(end) * length)
    context.stroke()
    context.beginPath()
    context.arc(x, y - .24 * outer, .16 * outer, 0, 2 * Math.PI)
    context.fillStyle = look.ink("surface", "#ffffff")
    context.fill()
    context.fillStyle = text
    context.font = "bold " + Math.max(10, outer * .16) + "px " + family
    context.fillText(String(data.rows[0].value), x, y - .24 * outer, .3 * outer)
  } else if (data.orientation) {
    const vertical = data.orientation === "vertical"
    items.forEach(({ box: { left, top, width: w, height: h }, opacity = 1 }, i) => {
      context.globalAlpha = opacity
      const previous = items[i - 1]?.box
      if (previous && vertical && top > previous.top) {
        context.save()
        context.beginPath()
        context.rect(left, previous.top, w, top - previous.top)
        context.clip()
        context.globalAlpha *= .32
        context.beginPath()
        for (let x = left - top + previous.top; x < left + w; x += 6) {
          context.moveTo(x, top)
          context.lineTo(x + top - previous.top, previous.top)
        }
        context.stroke()
        context.restore()
      } else if (previous && !vertical) {
        context.beginPath()
        context.moveTo(previous.left, previous.top + previous.height)
        context.lineTo(previous.left + previous.width, previous.top + previous.height)
        context.lineTo(left + w, top)
        context.lineTo(left, top)
        context.globalAlpha *= .22
        context.fill()
        context.globalAlpha = opacity
      }
      const span = vertical ? w : Math.min(110, width * .25)
      context.fillText(data.rows[i].id, vertical ? left + w / 2 : span / 2, vertical ? top + h + 12 : top + h / 2, Math.max(1, span - 4))
    })
  }
  context.restore()
}
