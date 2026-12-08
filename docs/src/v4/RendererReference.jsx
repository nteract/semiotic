import React from "react"
import { useLocation } from "./routing.jsx"

export function useDiagramRenderer() {
  const { search } = useLocation()
  return new URLSearchParams(search).get("renderer") === "svg" ? "svg" : "canvas"
}

export function RendererReference() {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  const reference = params.get("renderer") === "svg"
  if (reference) params.delete("renderer")
  else params.set("renderer", "svg")
  return (
    <a href={"?" + params.toString() + hash}>{reference ? "Open Canvas view" : "Open SVG reference"}</a>
  )
}
