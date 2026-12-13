import React from "react"

export default function StackArt() {
  return <svg viewBox="0 0 252 148" aria-hidden="true" fill="none">
    <circle cx="126" cy="74" r="71" fill="#242947" />
    <g strokeWidth="19" opacity=".86">
      <path d="M47 35H198" stroke="#79ddd0" />
      <path d="M47 114H198" stroke="#ffb06b" />
      <path d="M47 91C123 91 133 60 198 60" stroke="#ffb06b" />
      <path d="M47 59C129 59 131 90 198 90" stroke="#79ddd0" />
    </g>
    {[0, 174].map((x, side) => <g key={x} transform={`translate(${x} 0)`}>
      {[0,1,2,3,4].map(i => <g key={i} transform={`translate(${[9,2,12,5,9][i]} ${18 + 23 * i})`}>
        <rect width="60" height="21" rx="5" fill={i < 3 - side ? "#48bcb3" : "#eb8756"} stroke="#242947" />
        <path d="M58 4H11Q0 10 11 17H58Q53 10 58 4" fill="#fff4d7" />
        <path d="M18 9H50M18 12H43" stroke="#d9b389" />
        {i === side * 3 && <path d="M32 10h11v20l-5-4-6 4" fill="#c93144" />}
      </g>)}
    </g>)}
  </svg>
}
