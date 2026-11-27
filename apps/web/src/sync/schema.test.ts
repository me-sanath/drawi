import { describe, expect, it } from 'vitest'
import { isOlderSchema } from './schema'

const schema = (sequences: Record<string, number>) => ({ schemaVersion: 2, sequences })

describe('isOlderSchema', () => {
	it('is false for the same versions in a different key order', () => {
		expect(isOlderSchema(schema({ b: 2, a: 1 }), schema({ a: 1, b: 2 }))).toBe(false)
	})

	it('is true when a sequence is behind or missing', () => {
		expect(isOlderSchema(schema({ a: 1, b: 1 }), schema({ a: 1, b: 2 }))).toBe(true)
		expect(isOlderSchema(schema({ a: 1 }), schema({ a: 1, ink: 0 }))).toBe(true)
	})

	it('is false when the saved board is ahead of this client in any way', () => {
		expect(isOlderSchema(schema({ a: 1, b: 3 }), schema({ a: 2, b: 2 }))).toBe(false)
		expect(isOlderSchema(schema({ a: 1, future: 0 }), schema({ a: 2 }))).toBe(false)
	})

	it('is false without a saved schema', () => {
		expect(isOlderSchema(null, schema({ a: 1 }))).toBe(false)
	})
})
