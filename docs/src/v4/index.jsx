import React from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import "../index.css"
import "../../public/semiotic.css"
import "./handbook.css"
import "./reference-content.css"
import Handbook from "./Handbook.jsx"
import { LocationAwareRouteLoadErrorBoundary } from "../components/RouteLoadErrorBoundary.jsx"
import { installVitePreloadRecovery } from "../preloadRecovery.js"

installVitePreloadRecovery()
const root = createRoot(document.getElementById("root"))
root.render(
  <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <LocationAwareRouteLoadErrorBoundary>
      <Handbook />
    </LocationAwareRouteLoadErrorBoundary>
  </BrowserRouter>,
)
