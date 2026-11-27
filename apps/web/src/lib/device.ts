/** iPadOS Safari reports itself as a Mac by default, so a touch screen is what gives it away. */
export const isIPad =
	typeof navigator !== 'undefined' &&
	(/iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
