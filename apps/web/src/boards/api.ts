import { supabase } from '../lib/supabase'

export interface Board {
	id: string
	title: string
	updated_at: string
}

const cacheKey = (userId: string) => `drawi:boards:${userId}`

/** Last list seen online, so boards can still be opened offline. */
export function getCachedBoards(userId: string): Board[] {
	try {
		return JSON.parse(localStorage.getItem(cacheKey(userId)) ?? '[]') as Board[]
	} catch {
		return []
	}
}

function updateCache(userId: string, update: (boards: Board[]) => Board[]) {
	localStorage.setItem(cacheKey(userId), JSON.stringify(update(getCachedBoards(userId))))
}

export async function listBoards(userId: string) {
	const { data, error } = await supabase
		.from('boards')
		.select('id, title, updated_at')
		.is('deleted_at', null)
		.order('updated_at', { ascending: false })
	if (error) throw error
	updateCache(userId, () => data)
	return data as Board[]
}

export async function createBoard(userId: string, title = 'Untitled') {
	const { data, error } = await supabase.from('boards').insert({ title }).select('id, title, updated_at').single()
	if (error) throw error
	updateCache(userId, (boards) => [data, ...boards])
	return data as Board
}

export async function renameBoard(userId: string, id: string, title: string) {
	const { error } = await supabase.from('boards').update({ title }).eq('id', id)
	if (error) throw error
	updateCache(userId, (boards) => boards.map((b) => (b.id === id ? { ...b, title } : b)))
}

export async function deleteBoard(userId: string, id: string) {
	const { error } = await supabase.from('boards').update({ deleted_at: new Date().toISOString() }).eq('id', id)
	if (error) throw error
	updateCache(userId, (boards) => boards.filter((b) => b.id !== id))
}
