import { useEffect, useRef } from "react"
import type { SnapshotRenderer, SnapshotState } from "@semiotic-experiment/snapshot"
import { connectSnapshot } from "@semiotic-experiment/snapshot/framework"
import { NativeFallback } from "./NativeFallback"
import delivery from "./delivery.json"

interface Props {
  artifactUrl?: string
  renderer?: SnapshotRenderer
  onChange?: (state: SnapshotState) => void
  onError?: (error: unknown) => void
}

export function GeneratedChart({ artifactUrl = delivery.asset, renderer, onChange, onError }: Props) {
  const live = useRef<HTMLDivElement>(null)
  const fallback = useRef<HTMLDivElement>(null)
  const chart = useRef<ReturnType<typeof connectSnapshot> | undefined>(undefined)
  const events = useRef({ onChange, onError })
  useEffect(() => { events.current = { onChange, onError } }, [onChange, onError])
  useEffect(() => {
    chart.current = connectSnapshot(live.current!, fallback.current!, {
      onChange: state => events.current.onChange?.(state), onError: error => events.current.onError?.(error)
    })
    return () => { chart.current?.dispose(); chart.current = undefined }
  }, [])
  useEffect(() => { void chart.current?.update(artifactUrl, renderer) }, [artifactUrl, renderer])
  return <div>
    <div ref={fallback} data-snapshot-source={delivery.snapshotId}><NativeFallback /></div><div ref={live} />
  </div>
}
