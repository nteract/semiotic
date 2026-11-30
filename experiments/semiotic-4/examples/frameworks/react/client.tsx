import { StrictMode } from "react"
import { hydrateRoot } from "react-dom/client"
import { App } from "./App"
import "./demo.css"

hydrateRoot(document.getElementById("app")!, <StrictMode><App /></StrictMode>)
