import React, { useCallback } from "react"
import {
  Link as RouterLink,
  Navigate as RouterNavigate,
  useLocation as useRouterLocation,
  useNavigate as useRouterNavigate,
} from "react-router-dom"
import { handbookRoute, pagesRoute, publishedEdition } from "./pagesPaths.js"
export { useSearchParams } from "react-router-dom"

function destination(to) {
  if (!publishedEdition || !to) return to
  if (typeof to === "string") {
    const [, pathname, suffix] = /^([^?#]*)(.*)$/.exec(to)
    return pagesRoute(pathname) + suffix
  }
  return to.pathname ? { ...to, pathname: pagesRoute(to.pathname) } : to
}

export function Link({ to, ...props }) {
  return <RouterLink to={destination(to)} {...props} />
}

export function Navigate({ to, ...props }) {
  return <RouterNavigate to={destination(to)} {...props} />
}

export function useLocation() {
  const location = useRouterLocation()
  return publishedEdition ? { ...location, pathname: handbookRoute(location.pathname) } : location
}

export function useNavigate() {
  const navigate = useRouterNavigate()
  return useCallback(
    (to, options) => (typeof to === "number" ? navigate(to) : navigate(destination(to), options)),
    [navigate],
  )
}
