type Options = { source?: unknown; animation?: unknown; animationSource?: unknown }
export function bindMount<R extends {data?: unknown}, O extends Options, H extends {dispose(): void}>(
  mount: (element: HTMLElement, request?: R, options?: O) => H | Promise<H>
): (element: HTMLElement, inputs: { request?: R; data?: R["data"]; source?: O["source"]; animation?: O["animation"]; animationSource?: O["animationSource"] },
  changed?: (chart: H | null) => void, failed?: (error: unknown) => void) => () => void
