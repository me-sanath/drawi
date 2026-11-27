import type {
	LocalStore,
	RemoteRow,
	SyncRecord,
	SyncState,
	SyncStatePersistence,
	SyncStatus,
	SyncTransport,
} from './types'

export interface SyncEngineOptions<R extends SyncRecord> {
	local: LocalStore<R>
	transport: SyncTransport
	persistence: SyncStatePersistence
	clientId: string
	/** Upgrade records written by an older client. Return null to skip a record. */
	migrate?(record: SyncRecord): R | null
	debounceMs?: number
}

/** Incremental pulls re-read this much history to catch rows committed slightly out of order. */
const CURSOR_OVERLAP_MS = 10_000
const MAX_RETRY_MS = 30_000

/**
 * Last-writer-wins, per-record sync between a local store and a server.
 *
 * - Local edits are queued by id in a persisted outbox and pushed in batches.
 * - Remote changes never overwrite a record that still has an unpushed local edit.
 * - Deletes are tombstones, so a record missing from the server after a full pull
 *   is known to be local-only and gets uploaded.
 */
export class SyncEngine<R extends SyncRecord> {
	private readonly pending = new Set<string>()
	private readonly versions = new Map<string, number>()
	private cursor: string | null = null
	private status: SyncStatus = 'connecting'
	private readonly statusListeners = new Set<(status: SyncStatus) => void>()
	private readonly disposers: (() => void)[] = []
	private flushTimer: ReturnType<typeof setTimeout> | null = null
	private flushing: Promise<void> | null = null
	private flushAgain = false
	private retryMs = 1000
	private stopped = false
	private readonly debounceMs: number

	constructor(private readonly options: SyncEngineOptions<R>) {
		this.debounceMs = options.debounceMs ?? 400
	}

	async start() {
		const state = this.options.persistence.load()
		this.cursor = state.cursor
		for (const id of state.pending) this.pending.add(id)

		this.disposers.push(this.options.local.onLocalChange((ids) => this.markDirty(ids)))

		try {
			await this.pull()
		} catch {
			this.setStatus('offline')
		}

		this.disposers.push(
			this.options.transport.subscribe({
				onRows: (rows) => this.applyRows(rows.filter((r) => r.clientId !== this.options.clientId)),
				onConnected: () => void this.resync(),
				onDisconnected: () => this.setStatus('offline'),
			})
		)
		this.scheduleFlush(0)
	}

	stop() {
		this.stopped = true
		if (this.flushTimer) clearTimeout(this.flushTimer)
		for (const dispose of this.disposers.splice(0)) dispose()
		this.statusListeners.clear()
	}

	getStatus() {
		return this.status
	}

	onStatus(listener: (status: SyncStatus) => void) {
		this.statusListeners.add(listener)
		listener(this.status)
		return () => this.statusListeners.delete(listener)
	}

	/** Pull anything missed and push the outbox, e.g. after coming back online. */
	async resync() {
		if (this.stopped) return
		try {
			await this.pull()
			this.scheduleFlush(0)
		} catch {
			this.setStatus('offline')
		}
	}

	flushNow() {
		return this.flush()
	}

	/** Re-upload every local record, e.g. to rewrite a board in a newer record format. */
	markAllDirty() {
		this.markDirty(this.options.local.allIds())
	}

	private markDirty(ids: string[]) {
		for (const id of ids) {
			this.pending.add(id)
			this.versions.set(id, (this.versions.get(id) ?? 0) + 1)
		}
		this.persist()
		this.scheduleFlush(this.debounceMs)
	}

	private scheduleFlush(delay: number) {
		if (this.stopped) return
		if (this.flushTimer) clearTimeout(this.flushTimer)
		this.flushTimer = setTimeout(() => {
			this.flushTimer = null
			void this.flush()
		}, delay)
	}

	private async flush(): Promise<void> {
		if (this.flushing) {
			this.flushAgain = true
			return this.flushing
		}
		if (this.pending.size === 0) {
			if (this.status !== 'offline') this.setStatus('synced')
			return
		}
		this.flushing = this.pushPending().finally(() => {
			this.flushing = null
			if (this.flushAgain) {
				this.flushAgain = false
				this.scheduleFlush(0)
			}
		})
		return this.flushing
	}

	private async pushPending() {
		const ids = [...this.pending]
		const sentVersions = new Map(ids.map((id) => [id, this.versions.get(id) ?? 0]))
		const upserts: SyncRecord[] = []
		const deletes: string[] = []
		for (const id of ids) {
			const record = this.options.local.get(id)
			if (record) upserts.push(record)
			else deletes.push(id)
		}

		this.setStatus('syncing')
		try {
			await this.options.transport.push(upserts, deletes)
		} catch {
			this.setStatus('offline')
			this.scheduleFlush(this.retryMs)
			this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS)
			return
		}

		this.retryMs = 1000
		for (const id of ids) {
			if ((this.versions.get(id) ?? 0) === sentVersions.get(id)) {
				this.pending.delete(id)
				this.versions.delete(id)
			}
		}
		this.persist()
		this.setStatus(this.pending.size ? 'syncing' : 'synced')
		if (this.pending.size) this.scheduleFlush(0)
	}

	private async pull() {
		this.setStatus('syncing')
		const isFullPull = this.cursor === null
		const since = this.cursor ? new Date(Date.parse(this.cursor) - CURSOR_OVERLAP_MS).toISOString() : null
		const rows = await this.options.transport.pull(since)
		this.applyRows(rows)

		if (isFullPull) {
			const known = new Set(rows.map((r) => r.id))
			const localOnly = this.options.local.allIds().filter((id) => !known.has(id))
			if (localOnly.length) this.markDirty(localOnly)
		}
		this.setStatus(this.pending.size ? 'syncing' : 'synced')
	}

	private applyRows(rows: RemoteRow[]) {
		const puts: R[] = []
		const removes: string[] = []
		for (const row of rows) {
			if (!this.cursor || row.updatedAt > this.cursor) this.cursor = row.updatedAt
			if (this.pending.has(row.id)) continue
			if (row.deleted || !row.data) {
				if (this.options.local.get(row.id)) removes.push(row.id)
				continue
			}
			const record = this.options.migrate ? this.options.migrate(row.data) : (row.data as R)
			if (record) puts.push(record)
		}
		if (puts.length || removes.length) this.options.local.applyRemote(puts, removes)
		this.persist()
	}

	private persist() {
		const state: SyncState = { cursor: this.cursor, pending: [...this.pending] }
		this.options.persistence.save(state)
	}

	private setStatus(status: SyncStatus) {
		if (this.status === status) return
		this.status = status
		for (const listener of this.statusListeners) listener(status)
	}
}
