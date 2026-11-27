import type { SyncState, SyncStatePersistence } from '@drawi/sync'

/** One id per tab, so a tab can recognise realtime echoes of its own writes. */
export const clientId = crypto.randomUUID()

export function localSyncState(key: string, opts: { hasLocalContent(): boolean }): SyncStatePersistence {
	return {
		load(): SyncState {
			try {
				const state = JSON.parse(localStorage.getItem(key) ?? 'null') as SyncState | null
				if (!state) return { cursor: null, pending: [] }
				// If the board's local copy was cleared (e.g. Safari evicted it), an
				// incremental pull would miss everything older than the cursor.
				return opts.hasLocalContent() ? state : { cursor: null, pending: state.pending }
			} catch {
				return { cursor: null, pending: [] }
			}
		},
		save(state) {
			localStorage.setItem(key, JSON.stringify(state))
		},
	}
}
