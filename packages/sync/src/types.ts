export interface SyncRecord {
	id: string
	typeName: string
}

/** One row as stored on the server. `data` is null for tombstones. */
export interface RemoteRow {
	id: string
	data: SyncRecord | null
	deleted: boolean
	clientId: string
	/** ISO timestamp assigned by the server. */
	updatedAt: string
}

/** The local document, e.g. a tldraw store. */
export interface LocalStore<R extends SyncRecord> {
	get(id: string): R | undefined
	allIds(): string[]
	/** Apply changes that came from the server. Must not trigger `onLocalChange`. */
	applyRemote(puts: R[], removes: string[]): void
	/** Subscribe to changes made on this device. */
	onLocalChange(listener: (ids: string[]) => void): () => void
}

export interface SyncTransport {
	/** All rows (including tombstones) updated after `since`, or every row when `since` is null. */
	pull(since: string | null): Promise<RemoteRow[]>
	push(upserts: SyncRecord[], deletes: string[]): Promise<void>
	subscribe(handlers: {
		onRows(rows: RemoteRow[]): void
		onConnected(): void
		onDisconnected(): void
	}): () => void
}

export interface SyncState {
	/** Latest server timestamp seen, used for incremental pulls. */
	cursor: string | null
	/** Ids changed locally that the server hasn't acknowledged yet. */
	pending: string[]
}

/** Survives reloads so offline edits are pushed later. */
export interface SyncStatePersistence {
	load(): SyncState
	save(state: SyncState): void
}

export type SyncStatus = 'connecting' | 'syncing' | 'synced' | 'offline' | 'error'
