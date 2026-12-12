import React from "react"

// Each fruit has a silhouette that follows its family through every view.
export function Fruit({ id, x = 0, y = 0, size = 32 }) {
  const ink = { apples: "#d9543b", pears: "#a6b846", plums: "#805385", peaches: "#f29b45" }
  const outline = {
    apples: "M0 -10 C-16 -17 -21 -3 -13 11 Q-7 21 0 16 Q9 21 14 8 C20 -7 12 -16 0 -10Z",
    pears: "M0 -15 C-7 -15 -6 -5 -12 1 C-25 21 24 24 12 1 C6 -6 7 -15 0 -15Z",
    plums: "M-4 -13 C-19 -8 -15 18 1 17 C18 15 19 -12 4 -14Z",
    peaches: "M0 -12 C-20 -18 -22 9 0 18 C22 10 22 -18 0 -12Z"
  }
  return <g transform={`translate(${x} ${y}) scale(${size / 42})`} aria-hidden="true" pointerEvents="none">
    <path d="M0 -6 Q2 -17 -3 -22" fill="none" stroke="#534428" strokeWidth="2.2" />
    <path d="M-1 -16 Q7 -27 17 -21 Q12 -12 -1 -16" fill="#346248" />
    <path d={outline[id]} fill={ink[id]} stroke="#392411" strokeOpacity=".35" />
    {id === "peaches" && <path d="M0 -12 Q10 -5 0 18" fill="none" stroke="#bc6327" strokeWidth="1.4" />}
    <path d={id === "pears" ? "M-9 5 L-10 9" : "M-8 -5 Q-11 -2 -10 2"}
      stroke="#fff9cd" strokeWidth="3.1" strokeLinecap="round" fill="none" opacity=".8" />
  </g>
}

export default function OrchardArt() {
  return <svg viewBox="0 0 290 152" fill="none" aria-hidden="true">
    <path d="M12 144 Q68 33 267 27 M70 78 Q65 42 92 12 M155 46 Q202 62 225 82" stroke="#75845a" strokeWidth="4" />
    <path d="M65 75 Q10 76 8 24 Q56 23 65 75 M136 50 Q102 11 65 18 Q80 64 136 50 M181 50 Q196 8 255 6 Q238 40 181 50" fill="#387255"/>
    <path d="M67 81 Q80 142 145 140 Q139 92 67 81 M227 83 Q276 80 283 41 Q236 37 227 83" fill="#739453" />
    <path d="M67 76 27 40 M127 46 83 27 M187 47 231 19 M78 88 127 127 M232 79 268 51"
      stroke="#ffefc6" opacity=".68" strokeWidth="1.5" />
    <Fruit id="peaches" x={62} y={109} size={86} />
    <Fruit id="apples" x={111} y={68} size={87} />
    <Fruit id="pears" x={174} y={91} size={122} />
    <Fruit id="plums" x={224} y={112} size={72} />
    <Fruit id="plums" x={248} y={90} size={62} />
  </svg>
}
