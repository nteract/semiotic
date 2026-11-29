/**
 * A slot for code that only animated charts need. The code lives in a split
 * chunk; the slot is the small eager part that says whether it has arrived.
 *
 * Frames start the load and hold their first paint until it lands. Tests and
 * synchronous renderers install the engine up front with `provide`.
 */
export interface LazyEngine<T> {
  /** The engine once it is installed, otherwise `null`. */
  get(): T | null
  /** Install the engine now. */
  provide(value: T): void
  /** Start the load, or join the one in flight. */
  load(): Promise<T>
}

export function lazyEngine<T>(importer: () => Promise<T>): LazyEngine<T> {
  let engine: T | null = null
  let loading: Promise<T> | null = null
  return {
    get: () => engine,
    provide: (value) => {
      engine = value
    },
    load: () => {
      if (engine) return Promise.resolve(engine)
      loading ??= importer().then(
        (value) => (engine = value),
        (error) => {
          // Let a later mount try again instead of caching the failure.
          loading = null
          throw error
        }
      )
      return loading
    }
  }
}
