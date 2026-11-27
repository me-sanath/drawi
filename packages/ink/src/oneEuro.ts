/**
 * One Euro filter (Casiez et al., 2012): a low-pass filter whose cutoff rises
 * with speed, so slow movement is smoothed heavily and fast movement lags little.
 */
export interface OneEuroParams {
	/** Cutoff (Hz) at zero speed. Lower = smoother when moving slowly. */
	minCutoff: number
	/** How quickly the cutoff rises with speed. Higher = less lag on fast strokes. */
	beta: number
	/** Cutoff (Hz) used to smooth the derivative. */
	dCutoff: number
}

export interface OneEuroState {
	x: number
	dx: number
	t: number
}

function alpha(cutoff: number, dt: number) {
	const tau = 1 / (2 * Math.PI * cutoff)
	return 1 / (1 + tau / dt)
}

/** Advances the filter by one sample without mutating `prev`. `t` is in seconds. */
export function oneEuroStep(
	prev: OneEuroState | null,
	x: number,
	t: number,
	params: OneEuroParams
): OneEuroState {
	if (!prev) return { x, dx: 0, t }
	// Samples can share a timestamp (coalesced events); treat as ~240 Hz.
	const dt = t > prev.t ? t - prev.t : 1 / 240
	const rawDx = (x - prev.x) / dt
	const aD = alpha(params.dCutoff, dt)
	const dx = prev.dx + aD * (rawDx - prev.dx)
	const cutoff = params.minCutoff + params.beta * Math.abs(dx)
	const a = alpha(cutoff, dt)
	return { x: prev.x + a * (x - prev.x), dx, t }
}
