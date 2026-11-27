import { SyncEngine, type SyncStatus } from '@drawi/sync'
import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Editor } from 'tldraw'
import { DrawiEditor } from '../editor/DrawiEditor'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { createSupabaseAssetStore } from '../sync/assetStore'
import { isOlderSchema } from '../sync/schema'
import { createSupabaseTransport } from '../sync/supabaseTransport'
import { clientId, localSyncState } from '../sync/syncState'
import { createRecordMigrator, createTldrawLocalStore } from '../sync/tldrawLocalStore'
import { getCachedBoards, renameBoard } from './api'

interface BoardContextValue {
	title: string
	status: SyncStatus
	rename(title: string): void
}

const BoardContext = createContext<BoardContextValue | null>(null)

const STATUS_LABEL: Record<SyncStatus, string> = {
	connecting: 'Connecting…',
	syncing: 'Syncing…',
	synced: 'Saved to cloud',
	offline: 'Offline, changes saved on this device',
	error: 'Sync error',
}

export function BoardPage({ boardId, session }: { boardId: string; session: Session }) {
	const userId = session.user.id
	const [title, setTitle] = useState(
		() => getCachedBoards(userId).find((b) => b.id === boardId)?.title ?? 'Untitled'
	)
	const [status, setStatus] = useState<SyncStatus>('connecting')
	const [missing, setMissing] = useState(false)

	useEffect(() => {
		void supabase
			.from('boards')
			.select('title, deleted_at')
			.eq('id', boardId)
			.maybeSingle()
			.then(({ data, error }) => {
				if (error) return
				if (!data || data.deleted_at) setMissing(true)
				else setTitle(data.title)
			})
	}, [boardId])

	const assets = useMemo(() => createSupabaseAssetStore(supabase, userId, boardId), [userId, boardId])

	const onMount = useCallback(
		(editor: Editor) => {
			const currentSchema = editor.store.schema.serialize()
			const transport = createSupabaseTransport({
				supabase,
				boardId,
				clientId,
				schema: currentSchema,
				migrate: createRecordMigrator(editor),
			})
			const engine = new SyncEngine({
				local: createTldrawLocalStore(editor),
				transport,
				clientId,
				persistence: localSyncState(`drawi:sync:${userId}:${boardId}`, {
					hasLocalContent: () => editor.store.allRecords().some((r) => r.typeName === 'shape'),
				}),
			})
			engine.onStatus(setStatus)
			void engine.start().then(() => {
				if (isOlderSchema(transport.getPersistedSchema(), currentSchema)) engine.markAllDirty()
			})

			const resync = () => void engine.resync()
			const onVisibility = () => (document.visibilityState === 'hidden' ? void engine.flushNow() : resync())
			window.addEventListener('online', resync)
			document.addEventListener('visibilitychange', onVisibility)
			return () => {
				window.removeEventListener('online', resync)
				document.removeEventListener('visibilitychange', onVisibility)
				void engine.flushNow()
				engine.stop()
			}
		},
		[boardId, userId]
	)

	const rename = useCallback(
		(next: string) => {
			setTitle(next)
			renameBoard(userId, boardId, next).catch(() => {})
		},
		[userId, boardId]
	)

	const context = useMemo(() => ({ title, status, rename }), [title, status, rename])

	if (missing) {
		return (
			<main className="drawi-screen drawi-signin">
				<div className="drawi-signin-card">
					<p>This board doesn’t exist or was deleted.</p>
					<button className="drawi-button" onClick={() => navigate('/', { replace: true })}>
						Back to boards
					</button>
				</div>
			</main>
		)
	}

	return (
		<BoardContext.Provider value={context}>
			<DrawiEditor
				key={boardId}
				persistenceKey={`drawi-board-${boardId}`}
				assets={assets}
				TopPanel={BoardTopPanel}
				onMount={onMount}
			/>
		</BoardContext.Provider>
	)
}

function BoardTopPanel() {
	const board = useContext(BoardContext)!
	const [draft, setDraft] = useState(board.title)
	useEffect(() => setDraft(board.title), [board.title])

	function commit() {
		const next = draft.trim()
		if (next && next !== board.title) board.rename(next)
		else setDraft(board.title)
	}

	return (
		<div className="drawi-topbar">
			<button className="drawi-topbar-back" onClick={() => navigate('/')} title="All boards" aria-label="All boards">
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
					<path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
				</svg>
			</button>
			<input
				className="drawi-topbar-title"
				value={draft}
				aria-label="Board title"
				onChange={(e) => setDraft(e.target.value)}
				// iPadOS can focus the field from a tap without raising the keyboard;
				// focusing it from inside the tap's own handler does.
				onPointerUp={(e) => e.currentTarget.focus()}
				onBlur={commit}
				onKeyDown={(e) => {
					if (e.key === 'Enter') e.currentTarget.blur()
					if (e.key === 'Escape') {
						setDraft(board.title)
						e.currentTarget.blur()
					}
				}}
			/>
			<span className={`drawi-sync-dot drawi-sync-${board.status}`} title={STATUS_LABEL[board.status]} role="status" aria-label={STATUS_LABEL[board.status]} />
		</div>
	)
}
