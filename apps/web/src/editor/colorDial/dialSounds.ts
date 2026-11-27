import { atom } from 'tldraw'

const ENABLED_KEY = 'drawi:dial-sounds'
/** Rotating fast shouldn't turn the detents into a buzz. */
const MIN_TICK_GAP_MS = 25

export const dialSoundsEnabled = atom('dial sounds', localStorage.getItem(ENABLED_KEY) !== '0')

export function setDialSoundsEnabled(enabled: boolean) {
	dialSoundsEnabled.set(enabled)
	localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0')
}

let context: AudioContext | null = null
let noise: AudioBuffer | null = null
let lastTick = 0

function audio() {
	if (!context) {
		// Mix with whatever else is playing (and follow the silent setting) instead of interrupting it.
		const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
		if (session) session.type = 'ambient'
		context = new AudioContext()
		noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.05), context.sampleRate)
		const samples = noise.getChannelData(0)
		for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
	}
	if (context.state === 'suspended') void context.resume()
	return context
}

/** iOS only lets audio start inside a user gesture, so call this from pointer down. */
export function primeDialSounds() {
	if (dialSoundsEnabled.get()) audio()
}

/** A light tick as a colour passes the middle of the dial, or is picked. */
export function playDetent() {
	if (!dialSoundsEnabled.get()) return
	const wallClock = performance.now()
	if (wallClock - lastTick < MIN_TICK_GAP_MS) return
	lastTick = wallClock
	const ctx = audio()
	click(ctx, ctx.currentTime, { frequency: 2600, q: 5, gain: 0.05, decay: 0.014 })
}

function click(
	ctx: AudioContext,
	at: number,
	{ frequency, q, gain, decay }: { frequency: number; q: number; gain: number; decay: number }
) {
	const source = ctx.createBufferSource()
	source.buffer = noise
	const filter = ctx.createBiquadFilter()
	filter.type = 'bandpass'
	filter.frequency.value = frequency
	filter.Q.value = q
	const level = ctx.createGain()
	level.gain.setValueAtTime(gain, at)
	level.gain.exponentialRampToValueAtTime(0.0001, at + decay)
	source.connect(filter).connect(level).connect(ctx.destination)
	source.start(at)
	source.stop(at + decay + 0.01)
}
