const blues = ["#bdd7e7", "#6baed6", "#3182bd", "#08519c"]
const oranges = ["#fdd0a2", "#fdae6b", "#e6550d", "#a63603"]
export function likertColor(index, count) {
  const d = 2 * index + 1 - count
  if (!d) return "#b6babe"
  const level = Math.round((Math.abs(d) - (count % 2 ? 2 : 1)) * 3 / Math.max(2, 2 * (Math.floor(count / 2) - 1)))
  return (d < 0 ? oranges : blues)[count < 4 ? 2 : level]
}

export function gaugeSummary({ scene, data, rows }) {
  const format = rows[1].format ?? String
  const { id, value } = data.rows[0]
  const notes = scene.gauge.annotations.map(note => {
    // A tick often names its own value, for example "50%" or "Limit 80%".
    const numbers = note.label.match(/-?\d+(?:\.\d+)?/g) ?? []
    return numbers.some(n => Number(n) === note.value) ? note.label : note.label + " at " + format(note.value)
  })
  return [id + " " + format(value), ...notes].join(" · ")
}

export function guides(context, { scene, data, items, rows }, look, family) {
  const { width } = scene
  const text = look.ink("text", "#182831")
  context.save()
  context.font = "13px " + family
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillStyle = context.strokeStyle = text
  if (scene.gauge) {
    const [track, dial] = items
    const { center: [x, y], end, outer } = dial.mark
    const { annotations, needle, needleColor, hub, valueY, valueSize, caption, captionSize } = scene.gauge
    context.globalAlpha = dial.opacity ?? 1
    context.lineCap = "round"
    const line = (from, to, color, width) => {
      context.strokeStyle = color
      context.lineWidth = width
      context.beginPath()
      context.moveTo(...from)
      context.lineTo(...to)
      context.stroke()
    }
    for (const { from, to, color, needle: reference, at, anchor, size, label } of annotations) {
      if (reference) context.setLineDash([4, 3])
      line(from, to, color ?? text, 1.5)
      context.setLineDash([])
      context.fillStyle = color ?? text
      context.font = size + "px " + family
      context.textAlign = anchor === "middle" ? "center" : anchor
      context.fillText(label, ...at)
    }
    const ink = needleColor ?? text
    if (needle) line([x, y], [x + Math.cos(end) * needle, y + Math.sin(end) * needle], ink, hub * .6)
    if (hub) {
      context.beginPath()
      context.arc(x, y, hub, 0, 2 * Math.PI)
      context.fillStyle = ink
      context.fill()
    }
    // Keep the number and needle together during motion. At rest display
    // the exact source value, including its original fractional precision.
    const [lo, hi] = data.domain ?? [0, 100]
    const span = track.mark.end - track.mark.start
    const amount = (end - track.mark.start) / span
    const target = data.rows[0].value
    const value = end === scene.marks[1].end || !(span > 0) ? target
      : Number((lo + (hi - lo) * Math.max(0, Math.min(1, amount))).toFixed(Number.isInteger(target) ? 0 : 2))
    const format = rows[dial.first].format ?? String
    context.textAlign = "center"
    context.fillStyle = text
    context.font = "bold " + valueSize + "px " + family
    context.fillText(format(value), x, valueY, outer * .68)
    if (caption) {
      context.font = captionSize + "px " + family
      context.fillText(caption, x, valueY + outer * .172, outer * .95)
    }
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
