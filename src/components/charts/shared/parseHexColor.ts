/** Parse CSS hex notation, including shorthand and optional alpha. */
export function parseHexColor(input: string) {
  const hex = input.match(/^#([a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i)?.[1]
  if (!hex) return null
  const h = hex.length < 6 ? hex.replace(/./g, "$&$&") : hex
  const byte = (i: number) => parseInt(h.slice(i, i + 2), 16)
  return { r: byte(0), g: byte(2), b: byte(4), a: h.length === 8 ? byte(6) / 255 : 1 }
}
