// Timers exist in every runtime this package targets (browsers and Node) but aren't part of the ES lib.
declare function setTimeout(handler: () => void, timeout?: number): unknown
declare function clearTimeout(id: unknown): void
