import type { RemoteRow, SyncRecord, SyncTransport } from '@drawi/sync'
import type { SupabaseClient } from '@supabase/supabase-js'

const PAGE_SIZE = 1000
const PUSH_BATCH = 400
const COLUMNS = 'id, data, deleted, client_id, updated_at'

interface BoardRecordRow {
	id: string
	data: SyncRecord | null
	deleted: boolean
	client_id: string
	updated_at: string
}

export interface SupabaseTransport extends SyncTransport {
	/** The record schema saved on the board as of the last pull. */
	getPersistedSchema(): unknown
}

export function createSupabaseTransport(opts: {
	supabase: SupabaseClient
	boardId: string
	clientId: string
	/** Sent with the first push so other clients know which format the records are in. */
	schema: unknown
	/** Upgrade a record written in `persistedSchema` to the current format; null skips it. */
	migrate(record: SyncRecord, persistedSchema: unknown): SyncRecord | null
}): SupabaseTransport {
	const { supabase, boardId, clientId } = opts
	let schemaSent = false
	let persistedSchema: unknown = null

	const toRemoteRow = (row: BoardRecordRow): RemoteRow => ({
		id: row.id,
		data: row.data && persistedSchema ? opts.migrate(row.data, persistedSchema) : row.data,
		deleted: row.deleted,
		clientId: row.client_id,
		updatedAt: row.updated_at,
	})

	async function fetchRow(id: string) {
		const { data, error } = await supabase
			.from('board_records')
			.select(COLUMNS)
			.eq('board_id', boardId)
			.eq('id', id)
			.maybeSingle()
		if (error) throw error
		return data as BoardRecordRow | null
	}

	return {
		getPersistedSchema: () => persistedSchema,

		async pull(since) {
			const board = await supabase.from('boards').select('tl_schema').eq('id', boardId).single()
			if (board.error) throw board.error
			persistedSchema = board.data.tl_schema

			const rows: RemoteRow[] = []
			for (let from = 0; ; from += PAGE_SIZE) {
				let query = supabase
					.from('board_records')
					.select(COLUMNS)
					.eq('board_id', boardId)
					.order('updated_at', { ascending: true })
					.order('id', { ascending: true })
					.range(from, from + PAGE_SIZE - 1)
				if (since) query = query.gt('updated_at', since)
				const { data, error } = await query
				if (error) throw error
				rows.push(...(data as BoardRecordRow[]).map(toRemoteRow))
				if (data.length < PAGE_SIZE) return rows
			}
		},

		async push(upserts, deletes) {
			for (let i = 0; i < Math.max(upserts.length, deletes.length); i += PUSH_BATCH) {
				const { error } = await supabase.rpc('push_records', {
					p_board_id: boardId,
					p_client_id: clientId,
					p_upserts: upserts.slice(i, i + PUSH_BATCH),
					p_deletes: deletes.slice(i, i + PUSH_BATCH),
					p_schema: schemaSent ? null : opts.schema,
				})
				if (error) throw error
				schemaSent = true
				persistedSchema = opts.schema
			}
		},

		subscribe({ onRows, onConnected, onDisconnected }) {
			const channel = supabase
				.channel(`board-records:${boardId}:${clientId}`)
				.on(
					'postgres_changes',
					{ event: '*', schema: 'public', table: 'board_records', filter: `board_id=eq.${boardId}` },
					(payload) => {
						const row = payload.new as Partial<BoardRecordRow>
						if (!row || typeof row.id !== 'string' || row.client_id === clientId) return
						if (row.deleted || row.data) {
							onRows([toRemoteRow(row as BoardRecordRow)])
							return
						}
						// Realtime leaves out large values; read the row itself.
						fetchRow(row.id).then(
							(full) => full && onRows([toRemoteRow(full)]),
							() => onDisconnected()
						)
					}
				)
				.subscribe((status) => {
					if (status === 'SUBSCRIBED') onConnected()
					else onDisconnected()
				})
			return () => {
				void supabase.removeChannel(channel)
			}
		},
	}
}
