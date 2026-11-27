import { describe, expect, it } from 'vitest'
import {
	InkStabilizer,
	decodeInkPoints,
	encodeInkPoints,
	inkSvgPath,
	simplifyInk,
	stabilizerOptionsForSmoothing,
	type InkPoint,
	type InkSample,
} from './index'

function seededNoise(seed: number) {
	let s = seed
	return () => {
		s = (s * 1664525 + 1013904223) % 4294967296
		return s / 4294967296 - 0.5
	}
}

/** A horizontal line sampled at 240 Hz with ±1px jitter on y. */
function jitteryLine(count: number): InkSample[] {
	const noise = seededNoise(42)
	return Array.from({ length: count }, (_, i) => ({
		x: i * 2,
		y: 100 + noise() * 2,
		pressure: 0.5,
		t: (i * 1000) / 240,
	}))
}

function yVariance(points: readonly { y: number }[]) {
	const mean = points.reduce((a, p) => a + p.y, 0) / points.length
	return points.reduce((a, p) => a + (p.y - mean) ** 2, 0) / points.length
}

describe('encodeInkPoints / decodeInkPoints', () => {
	it('round-trips points at float32 precision', () => {
		const points: InkPoint[] = [
			{ x: 0, y: 0, pressure: 0.5 },
			{ x: 12.345, y: -6.789, pressure: 0.123 },
			{ x: 1024.5, y: 768.25, pressure: 1 },
		]
		const decoded = decodeInkPoints(encodeInkPoints(points))
		expect(decoded).toHaveLength(points.length)
		decoded.forEach((p, i) => {
			expect(p.x).toBeCloseTo(points[i]!.x, 3)
			expect(p.y).toBeCloseTo(points[i]!.y, 3)
			expect(p.pressure).toBeCloseTo(points[i]!.pressure, 5)
		})
	})

	it('handles empty input', () => {
		expect(decodeInkPoints(encodeInkPoints([]))).toEqual([])
	})
})

describe('InkStabilizer', () => {
	it('reduces jitter on a slow line', () => {
		const samples = jitteryLine(200)
		const stabilizer = new InkStabilizer(stabilizerOptionsForSmoothing(0.5))
		samples.forEach((s) => stabilizer.push(s))
		const out = stabilizer.getPoints().slice(10)
		expect(yVariance(out)).toBeLessThan(yVariance(samples.slice(10)) / 2)
	})

	it('peek does not change committed state', () => {
		const stabilizer = new InkStabilizer(stabilizerOptionsForSmoothing(0.5))
		jitteryLine(20).forEach((s) => stabilizer.push(s))
		const before = stabilizer.getPoints().slice()
		stabilizer.peek({ x: 500, y: 500, pressure: 1, t: 1000 })
		expect(stabilizer.getPoints()).toEqual(before)
	})

	it('ends exactly where the pen lifted', () => {
		const stabilizer = new InkStabilizer(stabilizerOptionsForSmoothing(1))
		const samples = jitteryLine(50)
		samples.forEach((s) => stabilizer.push(s))
		const last = stabilizer.finish().at(-1)!
		const raw = samples.at(-1)!
		expect(last.x).toBe(raw.x)
		expect(last.y).toBe(raw.y)
	})

	it('keeps small, slowly written loops open at full smoothing', () => {
		const radius = 5
		const options = stabilizerOptionsForSmoothing(1)
		const stabilizer = new InkStabilizer(options)
		// Three turns of a 10px loop at 60px/s: slow and tight, like the bowl of a small "e".
		const step = 60 / 240 / radius
		for (let i = 0; i * step < Math.PI * 6; i++) {
			const a = i * step
			stabilizer.push({ x: radius * Math.cos(a), y: radius * Math.sin(a), pressure: 0.5, t: (i * 1000) / 240 })
		}
		const smallest = Math.min(...stabilizer.getPoints().map((p) => Math.hypot(p.x, p.y)))
		expect(smallest).toBeGreaterThanOrEqual(radius - options.maxLag - 1e-9)
	})

	it('drops samples closer than minDistance', () => {
		const stabilizer = new InkStabilizer(stabilizerOptionsForSmoothing(0.5))
		stabilizer.push({ x: 0, y: 0, pressure: 0.5, t: 0 })
		expect(stabilizer.push({ x: 0.01, y: 0, pressure: 0.5, t: 4 })).toBeNull()
	})
})

describe('simplifyInk', () => {
	it('keeps endpoints and corners, drops collinear points', () => {
		const points: InkPoint[] = [
			{ x: 0, y: 0, pressure: 0.5 },
			{ x: 5, y: 0, pressure: 0.5 },
			{ x: 10, y: 0, pressure: 0.5 },
			{ x: 10, y: 5, pressure: 0.5 },
			{ x: 10, y: 10, pressure: 0.5 },
		]
		const out = simplifyInk(points, 0.1)
		expect(out.map((p) => [p.x, p.y])).toEqual([
			[0, 0],
			[10, 0],
			[10, 10],
		])
	})
})

describe('inkSvgPath', () => {
	it('renders a dot for a tap and a closed outline for a stroke', () => {
		expect(inkSvgPath([{ x: 0, y: 0, pressure: 0.5 }], { size: 4, isPen: true, complete: true })).toMatch(/a/)
		const stroke = jitteryLine(30).map(({ x, y, pressure }) => ({ x, y, pressure }))
		expect(inkSvgPath(stroke, { size: 4, isPen: true, complete: true })).toMatch(/^M.*Z$/)
	})
})
