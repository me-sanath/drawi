export interface InkSample {
	x: number
	y: number
	/** 0..1. Mice report 0.5, Apple Pencil reports real pressure. */
	pressure: number
	/** Milliseconds, e.g. `PointerEvent.timeStamp`. */
	t: number
}

export interface InkPoint {
	x: number
	y: number
	pressure: number
}
