export type EngineSource = string | URL | ArrayBuffer | ArrayBufferView | WebAssembly.Module
export function createTransactionalFeed<Request, Batch, Snapshot = unknown>(
  request: Request, options: { source: EngineSource }
): Promise<{ push(batch: Batch): Snapshot; snapshot(): Snapshot; dispose(): void }>
