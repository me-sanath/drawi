import type { InkPoint } from './types'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Uint8Array(128)
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i

/** Packs points as little-endian Float32 [x, y, pressure] triples, base64-encoded. */
export function encodeInkPoints(points: readonly InkPoint[]): string {
	const floats = new Float32Array(points.length * 3)
	points.forEach((p, i) => {
		floats[i * 3] = p.x
		floats[i * 3 + 1] = p.y
		floats[i * 3 + 2] = p.pressure
	})
	return bytesToBase64(new Uint8Array(floats.buffer))
}

export function decodeInkPoints(encoded: string): InkPoint[] {
	if (!encoded) return []
	const bytes = base64ToBytes(encoded)
	const floats = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4))
	const points: InkPoint[] = []
	for (let i = 0; i + 2 < floats.length; i += 3) {
		points.push({ x: floats[i]!, y: floats[i + 1]!, pressure: floats[i + 2]! })
	}
	return points
}

function bytesToBase64(bytes: Uint8Array): string {
	let out = ''
	let i = 0
	for (; i + 2 < bytes.length; i += 3) {
		const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!
		out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]! + ALPHABET[n & 63]!
	}
	const rest = bytes.length - i
	if (rest === 1) {
		const n = bytes[i]! << 16
		out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + '=='
	} else if (rest === 2) {
		const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8)
		out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]! + '='
	}
	return out
}

function base64ToBytes(b64: string): Uint8Array {
	const clean = b64.replace(/=+$/, '')
	const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4))
	let j = 0
	for (let i = 0; i < clean.length; i += 4) {
		const n =
			(LOOKUP[clean.charCodeAt(i)]! << 18) |
			(LOOKUP[clean.charCodeAt(i + 1)]! << 12) |
			((LOOKUP[clean.charCodeAt(i + 2)] ?? 0) << 6) |
			(LOOKUP[clean.charCodeAt(i + 3)] ?? 0)
		if (j < bytes.length) bytes[j++] = (n >> 16) & 255
		if (j < bytes.length) bytes[j++] = (n >> 8) & 255
		if (j < bytes.length) bytes[j++] = n & 255
	}
	return bytes
}
