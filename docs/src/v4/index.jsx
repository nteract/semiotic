import React, { lazy, Suspense } from "react"
import { createRoot } from "react-dom/client"
import { publishedEdition } from "./pagesPaths.js"
import { BrowserRouter } from "react-router-dom"
import "../index.css"
import "../../public/semiotic.css"
import "./handbook.css"
import "./reference-content.css"
import { LocationAwareRouteLoadErrorBoundary } from "../components/RouteLoadErrorBoundary.jsx"
import { installVitePreloadRecovery } from "../preloadRecovery.js"

const archive = /^\/v3(?:\/|$)/.test(window.location.pathname)
const Edition = archive
  ? lazy(async () => {
      const [app, { preserveArchiveLinks }] = await Promise.all([
        import("../App.jsx"),
        import("./archiveLinks.js"),
      ])
      preserveArchiveLinks(document.getElementById("root"))
      return app
    })
  : lazy(() => import("./Handbook.jsx"))

if (archive) document.documentElement.removeAttribute("data-handbook")
installVitePreloadRecovery()
const root = createRoot(document.getElementById("root"))
root.render(
  <BrowserRouter
    basename={publishedEdition ? "/v4" : archive ? "/v3" : "/"}
    future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
  >
    <LocationAwareRouteLoadErrorBoundary>
      <Suspense fallback={null}>
        <Edition />
      </Suspense>
    </LocationAwareRouteLoadErrorBoundary>
  </BrowserRouter>,
)
