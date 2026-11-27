type WebkitDocument = Document & {
	webkitFullscreenEnabled?: boolean
	webkitFullscreenElement?: Element | null
	webkitExitFullscreen?(): void
}
type WebkitElement = HTMLElement & { webkitRequestFullscreen?(): void }

const doc = document as WebkitDocument
const EVENTS = ['fullscreenchange', 'webkitfullscreenchange']

export function isFullscreen() {
	return !!(doc.fullscreenElement ?? doc.webkitFullscreenElement)
}

export function isFullscreenSupported() {
	return !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)
}

/** Opened from the Home Screen (or as an installed app) rather than in a browser tab. */
export function isStandalone() {
	return (
		(navigator as Navigator & { standalone?: boolean }).standalone === true ||
		matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
	)
}

export function subscribeToFullscreen(onChange: () => void) {
	for (const type of EVENTS) document.addEventListener(type, onChange)
	return () => {
		for (const type of EVENTS) document.removeEventListener(type, onChange)
	}
}

/** Resolves to whether the page actually went full screen; some browsers refuse without an error. */
export async function enterFullscreen(): Promise<boolean> {
	const el = document.documentElement as WebkitElement
	try {
		if (el.requestFullscreen) await el.requestFullscreen()
		else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen()
		else return false
	} catch {
		return false
	}
	if (isFullscreen()) return true
	return new Promise((resolve) => {
		const stop = subscribeToFullscreen(() => {
			stop()
			resolve(isFullscreen())
		})
		setTimeout(() => {
			stop()
			resolve(isFullscreen())
		}, 1000)
	})
}

export function exitFullscreen() {
	if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => {})
	else doc.webkitExitFullscreen?.()
}
