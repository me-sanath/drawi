import { describe, expect, it } from 'vitest'
import { InkInputMonitor, orderInkSamples } from './samples'
import type { InkSample } from './types'

const at = (t: number, x: number): InkSample => ({ x, y: 0, pressure: 0.5, t })

describe('orderInkSamples', () => {
	it('restores time order and drops re-delivered copies', () => {
		const delivered = [at(1, 0), at(2, 1), at(3, 2), at(2, 1), at(3, 2), at(4, 3), at(5, 4)]
		expect(orderInkSamples(delivered).map((s) => s.x)).toEqual([0, 1, 2, 3, 4])
	})

	it('keeps distinct samples that share a timestamp in arrival order', () => {
		expect(orderInkSamples([at(1, 0), at(1, 1), at(1, 2)]).map((s) => s.x)).toEqual([0, 1, 2])
	})
})

describe('InkInputMonitor', () => {
	it('rejects late and repeated samples and counts them', () => {
		const monitor = new InkInputMonitor()
		const accepted = [at(1, 0), at(2, 5), at(2, 5), at(1.5, 2), at(3, 10)].filter((s) =>
			monitor.accept(s, 0.5)
		)
		expect(accepted.map((s) => s.x)).toEqual([0, 5, 10])
		expect(monitor.stats).toMatchObject({ samples: 5, outOfOrder: 1, duplicates: 1, backtracks: 0 })
	})

	it('counts sharp reversals', () => {
		const monitor = new InkInputMonitor()
		for (const s of [at(1, 0), at(2, 5), at(3, 1), at(4, 6)]) monitor.accept(s, 0.5)
		expect(monitor.stats.backtracks).toBe(2)
	})
})
