import type { LocalStore, SyncRecord } from '@drawi/sync'
import type { Editor, SerializedSchema, TLRecord } from 'tldraw'

export function createTldrawLocalStore(editor: Editor): LocalStore<TLRecord> {
	const { store } = editor
	const isDocumentRecord = (r: TLRecord) => store.schema.types[r.typeName]?.scope === 'document'

	return {
		get(id) {
			const record = store.get(id as TLRecord['id'])
			return record && isDocumentRecord(record) ? record : undefined
		},
		allIds() {
			return store.allRecords().filter(isDocumentRecord).map((r) => r.id)
		},
		applyRemote(puts, removes) {
			store.mergeRemoteChanges(() => {
				if (puts.length) store.put(puts)
				if (removes.length) store.remove(removes as TLRecord['id'][])
			})
		},
		onLocalChange(listener) {
			return store.listen(
				({ changes }) => {
					const ids = [
						...Object.keys(changes.added),
						...Object.keys(changes.updated),
						...Object.keys(changes.removed),
					]
					if (ids.length) listener(ids)
				},
				{ source: 'user', scope: 'document' }
			)
		},
	}
}

export function createRecordMigrator(editor: Editor) {
	return (record: SyncRecord, persistedSchema: unknown): TLRecord | null => {
		const result = editor.store.schema.migratePersistedRecord(
			record as TLRecord,
			persistedSchema as SerializedSchema
		)
		return result.type === 'success' ? result.value : null
	}
}
