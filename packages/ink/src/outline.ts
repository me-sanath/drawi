import { getStroke } from 'perfect-freehand'
import type { InkPoint } from './types'

export interface OutlineOptions {
	/** Stroke diameter in the same units as the points. */
	size: number
	/** Use real pressure (pen) or simulate it from velocity (mouse/touch). */
	isPen: boolean
	/** False while the stroke is still being drawn. */
	complete: boolean
}

export function getInkOutline(points: readonly InkPoint[], options: OutlineOptions): number[][] {
	const input = points.map((p) => [p.x, p.y, p.pressure])
	return getStroke(input, {
		size: options.size,
		thinning: options.isPen ? 0.55 : 0.45,
		smoothing: 0.6,
		// Input is already stabilised; streamlining only adds lag and shrinks the loops of small letters.
		streamline: 0,
		simulatePressure: !options.isPen,
		easing: options.isPen ? easePressure : undefined,
		start: { cap: true, taper: 0 },
		end: { cap: true, taper: options.isPen ? 0 : options.size * 0.6 },
		last: options.complete,
	})
}

/** Light pens barely register; lift the low end so faint strokes stay visible. */
function easePressure(t: number) {
	return 0.25 + 0.75 * Math.sqrt(t)
}

/** Closed SVG path through the outline using quadratic midpoints. */
export function outlineToSvgPath(outline: number[][]): string {
	const len = outline.length
	if (len < 4) return ''
	const a = outline[0]!
	const b = outline[1]!
	const c = outline[2]!
	let d = `M${f(a[0]!)},${f(a[1]!)} Q${f(b[0]!)},${f(b[1]!)} ${f(avg(b[0]!, c[0]!))},${f(avg(b[1]!, c[1]!))} T`
	for (let i = 2; i < len - 1; i++) {
		const p = outline[i]!
		const q = outline[i + 1]!
		d += `${f(avg(p[0]!, q[0]!))},${f(avg(p[1]!, q[1]!))} `
	}
	return d + 'Z'
}

/** SVG path for a single tap (a dot). */
export function dotSvgPath(x: number, y: number, size: number): string {
	const r = size / 2
	return `M${f(x - r)},${f(y)} a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0 a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0Z`
}

export function inkSvgPath(points: readonly InkPoint[], options: OutlineOptions): string {
	const first = points[0]
	if (!first) return ''
	if (points.length < 3 && isTiny(points, options.size)) {
		return dotSvgPath(first.x, first.y, options.size * (options.isPen ? 0.5 + first.pressure * 0.5 : 1))
	}
	return outlineToSvgPath(getInkOutline(points, options))
}

function isTiny(points: readonly InkPoint[], size: number) {
	const a = points[0]!
	const b = points[points.length - 1]!
	return Math.hypot(a.x - b.x, a.y - b.y) < size
}

function avg(a: number, b: number) {
	return (a + b) / 2
}

function f(n: number) {
	return Math.round(n * 100) / 100
}
