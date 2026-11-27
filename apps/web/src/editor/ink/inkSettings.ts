import { atom } from 'tldraw'

const STORAGE_KEY = 'drawi:ink-smoothing'

function load(): number {
	const raw = Number(localStorage.getItem(STORAGE_KEY))
	return Number.isFinite(raw) && raw >= 0 && raw <= 1 && localStorage.getItem(STORAGE_KEY) !== null ? raw : 0.5
}

/** 0 = raw input, 1 = heavily smoothed. */
export const inkSmoothing = atom('drawi ink smoothing', load())

export function setInkSmoothing(value: number) {
	inkSmoothing.set(value)
	localStorage.setItem(STORAGE_KEY, String(value))
}
