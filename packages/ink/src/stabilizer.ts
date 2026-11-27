import { type OneEuroParams, type OneEuroState, oneEuroStep } from './oneEuro'
import type { InkPoint, InkSample } from './types'

export interface StabilizerOptions extends OneEuroParams {
	/** Samples closer than this (in input units) to the last accepted sample are dropped. */
	minDistance: number
	/** 0..1 exponential smoothing applied to pressure. Higher = smoother width. */
	pressureSmoothing: number
	/**
	 * The smoothed point is never further than this (in input units) from the
	 * pen. Tremor is smaller than this and is still smoothed away, but a loop
	 * can only shrink by this much: handwriting slows down in tight curves,
	 * which is exactly where the One Euro filter smooths (and lags) the most.
	 */
	maxLag: number
}

/**
 * Maps a user-facing smoothing amount (0 = raw, 1 = very smooth) to filter
 * parameters. Tuned for input in CSS pixels, so it behaves the same at any zoom.
 */
export function stabilizerOptionsForSmoothing(smoothing: number): StabilizerOptions {
	const s = Math.min(1, Math.max(0, smoothing))
	return {
		minCutoff: lerp(8, 0.6, s),
		beta: lerp(0.06, 0.012, s),
		dCutoff: 1,
		minDistance: lerp(0.25, 0.75, s),
		pressureSmoothing: lerp(0.2, 0.6, s),
		maxLag: lerp(0.25, 1.5, s),
	}
}

interface FilterState {
	x: OneEuroState
	y: OneEuroState
	pressure: number
}

/**
 * Turns raw pointer samples into stable stroke points. Feed it every coalesced
 * sample; use `peek` for predicted samples so they never disturb the real state.
 */
export class InkStabilizer {
	private state: FilterState | null = null
	private lastRaw: InkSample | null = null
	private readonly points: InkPoint[] = []

	constructor(private readonly options: StabilizerOptions) {}

	push(sample: InkSample): InkPoint | null {
		if (this.lastRaw && this.points.length > 0) {
			const d = Math.hypot(sample.x - this.lastRaw.x, sample.y - this.lastRaw.y)
			if (d < this.options.minDistance) return null
		}
		this.lastRaw = sample
		this.state = this.step(this.state, sample)
		const point = toPoint(this.state)
		this.points.push(point)
		return point
	}

	/** Returns where `sample` would land without committing it. */
	peek(sample: InkSample): InkPoint {
		return toPoint(this.step(this.state, sample))
	}

	/**
	 * Appends the last raw sample so the stroke ends exactly where the pen
	 * lifted instead of trailing behind it.
	 */
	finish(): InkPoint[] {
		const raw = this.lastRaw
		const tail = this.points[this.points.length - 1]
		if (raw && tail && (raw.x !== tail.x || raw.y !== tail.y)) {
			this.points.push({ x: raw.x, y: raw.y, pressure: tail.pressure })
		}
		return this.points
	}

	getPoints(): readonly InkPoint[] {
		return this.points
	}

	private step(prev: FilterState | null, sample: InkSample): FilterState {
		const t = sample.t / 1000
		const k = this.options.pressureSmoothing
		const x = oneEuroStep(prev?.x ?? null, sample.x, t, this.options)
		const y = oneEuroStep(prev?.y ?? null, sample.y, t, this.options)
		const lagX = x.x - sample.x
		const lagY = y.x - sample.y
		const lag = Math.hypot(lagX, lagY)
		const maxLag = this.options.maxLag
		if (lag > maxLag) {
			x.x = sample.x + (lagX / lag) * maxLag
			y.x = sample.y + (lagY / lag) * maxLag
		}
		return {
			x,
			y,
			pressure: prev ? prev.pressure * k + sample.pressure * (1 - k) : sample.pressure,
		}
	}
}

function toPoint(state: FilterState): InkPoint {
	return { x: state.x.x, y: state.y.x, pressure: state.pressure }
}

function lerp(a: number, b: number, t: number) {
	return a + (b - a) * t
}
