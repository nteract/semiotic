import {
  type ChangeSet,
  type Invalidation,
  type UpdateResult,
  UpdateResultTracker
} from "./pipelineUpdateContract"

export const DATA_INVALIDATIONS: readonly Invalidation[] = [
  "data",
  "domain",
  "layout",
  "scene-geometry",
  "data-paint",
  "overlay",
  "accessibility",
  "evidence"
]

export const RESTYLE_INVALIDATIONS: readonly Invalidation[] = [
  "scene-style",
  "data-paint",
  "accessibility",
  "evidence"
]

/** Whether a config patch re-derives retained data resources. */
export type RetainedDataEffect = "preserve" | "rebuild"

export interface ConfigPatchDependency {
  readonly retainedData: RetainedDataEffect
  readonly invalidations: readonly Invalidation[]
}

export const dependency = (
  retainedData: RetainedDataEffect,
  invalidations: readonly Invalidation[]
): ConfigPatchDependency => ({ retainedData, invalidations })

export const domainLayout: readonly Invalidation[] = [
  "domain", "layout", "scene-geometry", "data-paint", "overlay", "accessibility", "evidence"
]
export const layout: readonly Invalidation[] = [
  "layout", "scene-geometry", "data-paint", "overlay", "accessibility", "evidence"
]
export const geometry: readonly Invalidation[] = [
  "scene-geometry", "data-paint", "accessibility", "evidence"
]

export interface ConfigPatchClassification {
  readonly retainedData: RetainedDataEffect
  readonly invalidations: ReadonlySet<Invalidation>
}

/** Union effective keys only. Unknown keys use the family's safe fallback. */
export function classifyPatch(
  keys: readonly string[],
  table: Readonly<Record<string, ConfigPatchDependency>>,
  fallback: ConfigPatchDependency,
  override?: (key: string) => ConfigPatchDependency | undefined
): ConfigPatchClassification {
  let retainedData: RetainedDataEffect = "preserve"
  const invalidations = new Set<Invalidation>()
  for (const key of keys) {
    const effect = override?.(key) ??
      (Object.prototype.hasOwnProperty.call(table, key) ? table[key] : fallback)
    if (effect.retainedData === "rebuild") retainedData = "rebuild"
    for (const invalidation of effect.invalidations) invalidations.add(invalidation)
  }
  return { retainedData, invalidations }
}

type DataChangeKind = Extract<
  ChangeSet["kind"],
  "ingest" | "replace" | "remove" | "update" | "clear"
>

/** Common data, style and no-op bookkeeping for the retained scene stores. */
export class PipelineUpdates {
  protected readonly tracker = new UpdateResultTracker()

  get last(): UpdateResult {
    return this.tracker.last
  }

  subscribe(listener: () => void): () => void {
    return this.tracker.subscribe(listener)
  }

  recordData(kind: DataChangeKind, count?: number): UpdateResult {
    return this.tracker.record({ kind, ...(count === undefined ? {} : { count }) }, DATA_INVALIDATIONS)
  }

  recordNoop(kind: DataChangeKind | "restyle"): UpdateResult {
    return this.tracker.record({ kind, ...(kind === "restyle" ? {} : { count: 0 }) }, [])
  }

  recordRestyle(hasCustomRestyle: boolean): UpdateResult {
    return hasCustomRestyle
      ? this.tracker.record({ kind: "restyle" }, RESTYLE_INVALIDATIONS)
      : this.recordNoop("restyle")
  }
}
