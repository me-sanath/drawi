import type { InkPoint } from './types'

/**
 * Ramer–Douglas–Peucker simplification. Keep `tolerance` well below the stroke
 * width (in the same units as the points) so handwriting detail survives.
 */
export function simplifyInk(points: readonly InkPoint[], tolerance: number): InkPoint[] {
	if (points.length < 3) return points.slice()
	const keep = new Uint8Array(points.length)
	keep[0] = 1
	keep[points.length - 1] = 1
	const stack: [number, number][] = [[0, points.length - 1]]
	const tol2 = tolerance * tolerance

	while (stack.length) {
		const [start, end] = stack.pop()!
		let maxDist = 0
		let index = -1
		for (let i = start + 1; i < end; i++) {
			const d = segmentDistanceSq(points[i]!, points[start]!, points[end]!)
			if (d > maxDist) {
				maxDist = d
				index = i
			}
		}
		if (index !== -1 && maxDist > tol2) {
			keep[index] = 1
			stack.push([start, index], [index, end])
		}
	}

	return points.filter((_, i) => keep[i] === 1)
}

function segmentDistanceSq(p: InkPoint, a: InkPoint, b: InkPoint) {
	const dx = b.x - a.x
	const dy = b.y - a.y
	const len2 = dx * dx + dy * dy
	let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
	t = Math.max(0, Math.min(1, t))
	const x = a.x + t * dx - p.x
	const y = a.y + t * dy - p.y
	return x * x + y * y
}
