import { useSession } from './auth/useSession'
import { SignIn } from './auth/SignIn'
import { BoardList } from './boards/BoardList'
import { BoardPage } from './boards/BoardPage'
import { DrawiEditor } from './editor/DrawiEditor'
import { navigate, usePathname } from './lib/router'

export function App() {
	const path = usePathname()
	const session = useSession()

	if (path === '/local') return <DrawiEditor persistenceKey="drawi-local" TopPanel={LocalTopPanel} />
	if (session === undefined) return <main className="drawi-screen" />
	if (!session) return <SignIn />

	const boardId = /^\/b\/([0-9a-f-]{36})\/?$/.exec(path)?.[1]
	if (boardId) return <BoardPage boardId={boardId} session={session} />
	return <BoardList session={session} />
}

function LocalTopPanel() {
	return (
		<div className="drawi-topbar">
			<span className="drawi-topbar-note">This device only</span>
			<button className="drawi-link" onClick={() => navigate('/')}>
				Sign in to sync
			</button>
		</div>
	)
}
