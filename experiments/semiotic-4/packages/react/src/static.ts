import { createElement as h, useEffect, useMemo, useRef } from "react"
import { attachStaticChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"

export type { StaticChartInputs as StaticChartProps } from "@semiotic-experiment/static-host"

export function StaticChart({ request, fallback, source, animation, animationSource, onChartChange }: StaticChartInputs) {
  const live = useRef<HTMLDivElement>(null)
  const server = useRef<HTMLDivElement>(null)
  const attached = useRef<MountedChart | null>(null)
  const changed = useRef(onChartChange)
  useEffect(() => { changed.current = onChartChange }, [onChartChange])
  const data = useMemo(() => staticFallback(fallback), [fallback])
  useEffect(() => {
    if (!live.current || !server.current) return
    const chart = attachStaticChart(live.current, request, { source, animation, animationSource, fallbackElement: server.current, onChartChange: chart => changed.current?.(chart) })
    attached.current = chart
    return () => { attached.current = null; chart.dispose() }
  }, [request, source])
  useEffect(() => { attached.current?.setAnimation(animation, animationSource) }, [animation, animationSource])
  return h("div", { "data-static-chart": "" },
    h("div", { ref: server, "data-static-fallback": "" }, data && [
      h("img", { key: "plot", src: data.image, width: data.width, height: data.height, alt: data.title, style: { maxWidth: "100%", height: "auto" } }),
      h("table", { key: "data" },
        h("caption", null, data.caption),
        h("thead", null, h("tr", null, data.columns.map((column, i) => h("th", { key: i, scope: "col" }, column)))),
        h("tbody", null, data.rows.map(row => h("tr", { key: row.id }, row.cells.map((cell, i) => h("td", { key: i }, cell))))))
    ]),
    h("div", { ref: live, "data-static-live": "" }))
}
