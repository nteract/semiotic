import React from "react"

export default function FerryArt() {
  return <svg viewBox="0 0 252 148" aria-hidden="true" fill="none">
    <circle cx="162" cy="64" r="58" fill="#ffbe63" />
    <path fill="#91cbc9" d="M9 100l39-20 30 11 49-24 57 21 36-11 27 22v18H9z" />
    <path fill="#407988" d="M5 110l65-21 21 6 43-7 47 13 55-8 10 24H5z" />
    <path d="M39 49q7-3 12 3 3-8 15-8M72 29q8-3 14 3 3-8 12-8" stroke="#3c8497" strokeWidth="3" strokeLinecap="round" />
    <path d="M125 33v42m-11-28h23" stroke="#122e42" strokeWidth="3" />
    <path d="M123 34L92 39l31 4z" fill="#d7492e" />
    <path d="M79 57h19v15H79z" fill="#172e3e" />
    <path d="M79 54h19v7H79z" fill="#d85033" />
    <path d="M58 79h43V62h55l10 17h13l7 17H46z" fill="#fffbeb" stroke="#122e42" strokeWidth="2.5" />
    <path d="M112 70h10m4 0h10m4 0h10" stroke="#15364b" strokeWidth="7" />
    {Array.from({ length: 10 }, (_, i) => <rect key={i} x={62 + 11 * i} y="84" width="7" height="7" rx="1" fill="#15364b" />)}
    <path d="M28 95h129l49-7-26 33H52z" fill="#142f43" />
    <path d="M44 111h144l-9 10H54z" fill="#e15b3e" />
    <circle cx="160" cy="100" r="6.5" stroke="#fef7da" strokeWidth="3" />
    {[0, 1, 2].map(i => <path key={i}
      d={`M${8 + 17*i} ${116 + 10*i}` + "q9-5 18 0t18 0".repeat(6-i)}
      stroke={["#68d6d0", "#368b98", "#61c8bf"][i]} strokeWidth="5" strokeLinecap="round" />)}
  </svg>
}
