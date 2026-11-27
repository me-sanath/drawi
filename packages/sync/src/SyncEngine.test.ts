import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncEngine } from './SyncEngine'
import type { LocalStore, RemoteRow, SyncRecord, SyncState, SyncTransport } from './types'

interface Rec extends SyncRecord {
	value: string
}

class FakeStore implements LocalStore<Rec> {
	records = new Map<string, Rec>()
	private listeners = new Set<(ids: string[]) => void>()
	get(id: string) {
		return this.records.get(id)
	}
	allIds() {
		return [...this.records.keys()]
	}
	applyRemote(puts: Rec[], removes: string[]) {
		for (const r of puts) this.records.set(r.id, r)
		for (const id of removes) this.records.delete(id)
	}
	onLocalChange(listener: (ids: string[]) => void) {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}
	userPut(rec: Rec) {
		this.records.set(rec.id, rec)
		this.listeners.forEach((l) => l([rec.id]))
	}
	userDelete(id: string) {
		this.records.delete(id)
		this.listeners.forEach((l) => l([id]))
	}
}

class FakeServer {
	rows = new Map<string, RemoteRow>()
	clock = 0
	failPushes = false
	pushes: { upserts: SyncRecord[]; deletes: string[] }[] = []
	handlers: Parameters<SyncTransport['subscribe']>[0] | null = null

	transport(clientId: string): SyncTransport {
		return {
			pull: async (since) =>
				[...this.rows.values()].filter((r) => since === null || r.updatedAt > since),
			push: async (upserts, deletes) => {
				if (this.failPushes) throw new Error('offline')
				this.pushes.push({ upserts, deletes })
				const updatedAt = this.nextTime()
				for (const data of upserts)
					this.rows.set(data.id, { id: data.id, data, deleted: false, clientId, updatedAt })
				for (const id of deletes) this.rows.set(id, { id, data: null, deleted: true, clientId, updatedAt })
			},
			subscribe: (handlers) => {
				this.handlers = handlers
				return () => (this.handlers = null)
			},
		}
	}

	nextTime() {
		this.clock += 1000
		return new Date(Date.UTC(2026, 10, 27) + this.clock).toISOString()
	}

	remoteWrite(row: Omit<RemoteRow, 'updatedAt'>) {
		const full = { ...row, updatedAt: this.nextTime() }
		this.rows.set(row.id, full)
		this.handlers?.onRows([full])
	}
}

function memoryPersistence(initial: SyncState = { cursor: null, pending: [] }) {
	let state = initial
	return {
		load: () => state,
		save: (s: SyncState) => (state = s),
		get state() {
			return state
		},
	}
}

const rec = (id: string, value: string): Rec => ({ id, typeName: id.split(':')[0]!, value })

describe('SyncEngine', () => {
	beforeEach(() => vi.useFakeTimers())
	afterEach(() => vi.useRealTimers())

	async function setup(opts: { store?: FakeStore; server?: FakeServer; state?: SyncState } = {}) {
		const store = opts.store ?? new FakeStore()
		const server = opts.server ?? new FakeServer()
		const persistence = memoryPersistence(opts.state)
		const engine = new SyncEngine({
			local: store,
			transport: server.transport('me'),
			persistence,
			clientId: 'me',
			debounceMs: 100,
		})
		await engine.start()
		await vi.runAllTimersAsync()
		return { store, server, persistence, engine }
	}

	it('pushes local edits in a debounced batch and clears the outbox', async () => {
		const { store, server, persistence } = await setup()
		store.userPut(rec('shape:a', '1'))
		store.userPut(rec('shape:b', '1'))
		expect(persistence.state.pending).toEqual(['shape:a', 'shape:b'])
		await vi.runAllTimersAsync()
		expect(server.pushes).toHaveLength(1)
		expect(server.pushes[0]!.upserts.map((r) => r.id)).toEqual(['shape:a', 'shape:b'])
		expect(persistence.state.pending).toEqual([])
	})

	it('pushes deletes as tombstones', async () => {
		const { store, server } = await setup()
		store.userPut(rec('shape:a', '1'))
		await vi.runAllTimersAsync()
		store.userDelete('shape:a')
		await vi.runAllTimersAsync()
		expect(server.rows.get('shape:a')?.deleted).toBe(true)
	})

	it('applies remote changes but never overwrites an unpushed local edit', async () => {
		const server = new FakeServer()
		server.failPushes = true
		const { store } = await setup({ server })
		store.userPut(rec('shape:a', 'local'))
		await vi.advanceTimersByTimeAsync(150)

		server.remoteWrite({ id: 'shape:a', data: rec('shape:a', 'remote'), deleted: false, clientId: 'other' })
		server.remoteWrite({ id: 'shape:b', data: rec('shape:b', 'remote'), deleted: false, clientId: 'other' })
		expect(store.get('shape:a')?.value).toBe('local')
		expect(store.get('shape:b')?.value).toBe('remote')
	})

	it('ignores realtime echoes of its own writes', async () => {
		const { store, server } = await setup()
		store.records.set('shape:a', rec('shape:a', 'newer'))
		server.remoteWrite({ id: 'shape:a', data: rec('shape:a', 'echo'), deleted: false, clientId: 'me' })
		expect(store.get('shape:a')?.value).toBe('newer')
	})

	it('on first sync uploads local-only records and removes ones deleted elsewhere', async () => {
		const server = new FakeServer()
		server.rows.set('shape:gone', {
			id: 'shape:gone',
			data: null,
			deleted: true,
			clientId: 'other',
			updatedAt: server.nextTime(),
		})
		const store = new FakeStore()
		store.records.set('shape:gone', rec('shape:gone', 'stale'))
		store.records.set('shape:new', rec('shape:new', 'offline work'))

		await setup({ store, server })
		expect(store.get('shape:gone')).toBeUndefined()
		expect(server.rows.get('shape:new')?.data).toEqual(rec('shape:new', 'offline work'))
	})

	it('keeps the outbox across failures and pushes once back online', async () => {
		const server = new FakeServer()
		server.failPushes = true
		const { store, persistence, engine } = await setup({ server })
		store.userPut(rec('shape:a', '1'))
		await vi.advanceTimersByTimeAsync(150)
		expect(engine.getStatus()).toBe('offline')
		expect(persistence.state.pending).toEqual(['shape:a'])

		server.failPushes = false
		await vi.runAllTimersAsync()
		expect(server.rows.has('shape:a')).toBe(true)
		expect(persistence.state.pending).toEqual([])
		expect(engine.getStatus()).toBe('synced')
	})

	it('pushes edits left in the persisted outbox from a previous session', async () => {
		const store = new FakeStore()
		store.records.set('shape:a', rec('shape:a', 'from last session'))
		const server = new FakeServer()
		server.rows.set('shape:a', {
			id: 'shape:a',
			data: rec('shape:a', 'old'),
			deleted: false,
			clientId: 'other',
			updatedAt: server.nextTime(),
		})
		await setup({ store, server, state: { cursor: null, pending: ['shape:a'] } })
		expect(store.get('shape:a')?.value).toBe('from last session')
		expect(server.rows.get('shape:a')?.data).toEqual(rec('shape:a', 'from last session'))
	})
})
