// Each bag is one reading. Each spine is one book inside it.
export function bookBag({ amount }, { x, y, scales }) {
  const width = Math.min(108, scales.x.bandwidth * .8)
  const height = scales.y(0) - scales.y(1)
  const left = x - width / 2
  const drawing = []
  if (!amount) return { shape: "path", points: [[left, y], [left + width, y]], stroke: "series", strokeWidth: 2 }
  if (height < 6 || amount > 12) return { shape: "rect", x: left, y, width, height: height * amount }
  for (let i = 0; i < amount; i++) {
    const top = y + i * height + (i ? 0 : 2)
    const spine = height - (i ? 2 : 4)
    drawing.push(
      { shape: "rect", x: left, y: top + 1, width, height: spine, fill: "series" },
      { shape: "rect", x: left + width * .12, y: top + 1, width: width * .06, height: spine, fill: "surface" },
      { shape: "rect", x: left + width * .32, y: top + height * .43, width: width * .48, height: height * .14, fill: "surface" }
    )
  }
  return { drawing, hitArea: { shape: "rect", x: left, y, width, height: amount * height } }
}
