import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { createBoard, deleteBoard, getCachedBoards, listBoards, type Board } from './api'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function BoardList({ session }: { session: Session }) {
	const userId = session.user.id
	const [boards, setBoards] = useState<Board[]>(() => getCachedBoards(userId))
	const [offline, setOffline] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let active = true
		const refresh = () =>
			listBoards(userId).then(
				(next) => {
					if (!active) return
					setBoards(next)
					setOffline(false)
				},
				() => active && setOffline(true)
			)
		void refresh()
		window.addEventListener('online', refresh)
		return () => {
			active = false
			window.removeEventListener('online', refresh)
		}
	}, [userId])

	async function handleCreate() {
		setBusy(true)
		setError(null)
		try {
			const board = await createBoard(userId)
			navigate(`/b/${board.id}`)
		} catch {
			setError(offline ? 'New boards need a connection. Existing boards work offline.' : 'Could not create a board.')
			setBusy(false)
		}
	}

	async function handleDelete(board: Board) {
		if (!window.confirm(`Delete “${board.title}”?`)) return
		try {
			await deleteBoard(userId, board.id)
			setBoards((list) => list.filter((b) => b.id !== board.id))
		} catch {
			setError('Could not delete the board.')
		}
	}

	return (
		<main className="drawi-screen drawi-boards">
			<header className="drawi-boards-header">
				<h1 className="drawi-wordmark">
					<img src="/logo.svg" alt="drawi" />
				</h1>
				<div className="drawi-boards-actions">
					{offline && <span className="drawi-badge">Offline</span>}
					<button className="drawi-button drawi-button-primary" onClick={handleCreate} disabled={busy}>
						New board
					</button>
					<button className="drawi-link" onClick={() => void supabase.auth.signOut()}>
						Sign out
					</button>
				</div>
			</header>

			{error && <p className="drawi-error">{error}</p>}

			{boards.length === 0 ? (
				<p className="drawi-muted drawi-empty">No boards yet. Create one to start drawing.</p>
			) : (
				<ul className="drawi-board-grid">
					{boards.map((board) => (
						<li key={board.id} className="drawi-board-card">
							<a
								href={`/b/${board.id}`}
								onClick={(e) => {
									e.preventDefault()
									navigate(`/b/${board.id}`)
								}}
							>
								<span className="drawi-board-title">{board.title}</span>
								<span className="drawi-muted">{dateFormat.format(new Date(board.updated_at))}</span>
							</a>
							<button className="drawi-link drawi-board-delete" onClick={() => handleDelete(board)}>
								Delete
							</button>
						</li>
					))}
				</ul>
			)}
		</main>
	)
}
