import type { InkSample } from './types'

/**
 * Puts pointer samples back in time order and drops re-delivered copies.
 * iPadOS Safari can hand out coalesced samples late or more than once, which
 * makes a stroke double back on itself and render broken.
 */
export function orderInkSamples(samples: readonly InkSample[]): InkSample[] {
	const sorted = [...samples].sort((a, b) => a.t - b.t)
	const out: InkSample[] = []
	for (const s of sorted) {
		const prev = out[out.length - 1]
		if (prev && prev.t === s.t && prev.x === s.x && prev.y === s.y) continue
		out.push(s)
	}
	return out
}

export interface InkInputStats {
	events: number
	samples: number
	/** Samples older than one already received. */
	outOfOrder: number
	/** Exact repeats of the previous sample. */
	duplicates: number
	/** Jumps of over 1px that reverse direction. */
	backtracks: number
	zeroPressure: number
}

/** Counts input problems as samples arrive, for diagnosing pen input on a device. */
export class InkInputMonitor {
	readonly stats: InkInputStats = {
		events: 0,
		samples: 0,
		outOfOrder: 0,
		duplicates: 0,
		backtracks: 0,
		zeroPressure: 0,
	}
	private last: InkSample | null = null
	private lastDx = 0
	private lastDy = 0

	event() {
		this.stats.events++
	}

	/** Returns false for samples that should be skipped while drawing live. */
	accept(sample: InkSample, rawPressure: number): boolean {
		const s = this.stats
		s.samples++
		if (rawPressure === 0) s.zeroPressure++
		const last = this.last
		if (last) {
			if (sample.t < last.t) {
				s.outOfOrder++
				return false
			}
			if (sample.t === last.t && sample.x === last.x && sample.y === last.y) {
				s.duplicates++
				return false
			}
			const dx = sample.x - last.x
			const dy = sample.y - last.y
			if (Math.hypot(dx, dy) > 1) {
				if (dx * this.lastDx + dy * this.lastDy < 0) s.backtracks++
				this.lastDx = dx
				this.lastDy = dy
			}
		}
		this.last = sample
		return true
	}
}
