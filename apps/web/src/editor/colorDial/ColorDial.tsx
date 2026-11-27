import {
	useEffect,
	useRef,
	useState,
	type PointerEvent as ReactPointerEvent,
	type WheelEvent as ReactWheelEvent,
} from 'react'
import {
	DefaultColorStyle,
	getColorValue,
	useEditor,
	useRelevantStyles,
	useTranslation,
	useValue,
	type TLDefaultColorStyle,
} from 'tldraw'
import { GripDots } from '../GripDots'
import { playDetent, primeDialSounds } from './dialSounds'

const COLORS = DefaultColorStyle.values.filter((c) => c !== 'white') as TLDefaultColorStyle[]
const SEGMENT = 360 / COLORS.length
const OUTER = 84
const INNER = 42
const HUB = 31
/** Room for the selected segment to stick out past the ring. */
const POP = 6
const GRIP_GAP = 8
const GRIP_HEIGHT = 34
const EDGE_MARGIN = 12
/** The middle of the visible semicircle, pointing left. */
const MIDDLE = 180
/** Rotations at which a segment's centre sits on `MIDDLE`. */
const SNAP_OFFSET = mod(MIDDLE - SEGMENT / 2, SEGMENT)

const POSITION_KEY = 'drawi:color-dial-y'

/**
 * A colour ring centred on the right edge of the screen, so only its left
 * half shows. Drag or scroll the ring to rotate more colours into view, tap a
 * segment to use it, and drag the grip to slide the dial along the edge. The
 * current colour turns to the middle of the semicircle.
 */
export function ColorDial() {
	const editor = useEditor()
	const msg = useTranslation()
	const [snapping, setSnapping] = useState(false)
	const [centerY, setCenterY] = useDialPosition()
	const gesture = useRef<{ lastAngle: number; moved: boolean; x: number; y: number } | null>(null)
	const svgRef = useRef<SVGSVGElement>(null)
	const snapTimer = useRef(0)

	const styles = useRelevantStyles([DefaultColorStyle])
	const current = useValue(
		'dial colour',
		() => {
			const shared = styles?.get(DefaultColorStyle)
			if (shared?.type === 'shared') return shared.value as TLDefaultColorStyle
			if (shared?.type === 'mixed') return null
			return editor.getStyleForNextShape(DefaultColorStyle)
		},
		[editor, styles]
	)
	const palette = useValue('dial palette', () => editor.getCurrentTheme().colors[editor.getColorMode()], [editor])
	const isReadonly = useValue('readonly', () => editor.getIsReadonly(), [editor])
	const [rotation, setRotation] = useState(() => middleRotation(current ?? 'black') ?? SNAP_OFFSET)
	const liveRotation = useRef(rotation)
	liveRotation.current = rotation

	/** Turns the ring freely, ticking each time a new colour reaches the middle. */
	function rotateBy(delta: number) {
		const before = middleIndex(liveRotation.current)
		liveRotation.current += delta
		if (middleIndex(liveRotation.current) !== before) playDetent()
		setRotation((r) => r + delta)
	}

	function turnToMiddle(color: TLDefaultColorStyle) {
		const target = middleRotation(color)
		if (target === null) return
		setSnapping(true)
		setRotation((r) => r + shortestDelta(r, target))
	}

	useEffect(() => {
		if (current && !gesture.current) turnToMiddle(current)
	}, [current])

	if (isReadonly) return null

	function pickColor(color: TLDefaultColorStyle) {
		editor.markHistoryStoppingPoint('change color')
		editor.run(() => {
			if (editor.isIn('select')) editor.setStyleForSelectedShapes(DefaultColorStyle, color)
			editor.setStyleForNextShapes(DefaultColorStyle, color)
		})
	}

	/** Offset from the ring's centre, which is the middle of the svg's right edge. */
	function offsetAt(e: { clientX: number; clientY: number }) {
		const rect = svgRef.current!.getBoundingClientRect()
		return { x: e.clientX - rect.right, y: e.clientY - (rect.top + rect.height / 2) }
	}

	function angleAt(e: { clientX: number; clientY: number }) {
		const { x, y } = offsetAt(e)
		return toDegrees(Math.atan2(y, x))
	}

	function onRingDown(e: ReactPointerEvent<SVGSVGElement>) {
		e.stopPropagation()
		e.currentTarget.setPointerCapture(e.pointerId)
		primeDialSounds()
		setSnapping(false)
		gesture.current = { lastAngle: angleAt(e), moved: false, x: e.clientX, y: e.clientY }
	}

	function onRingMove(e: ReactPointerEvent<SVGSVGElement>) {
		const g = gesture.current
		if (!g) return
		if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return
		g.moved = true
		const angle = angleAt(e)
		const delta = shortestDelta(g.lastAngle, angle)
		g.lastAngle = angle
		rotateBy(delta)
	}

	function onRingUp(e: ReactPointerEvent<SVGSVGElement>) {
		const g = gesture.current
		gesture.current = null
		if (!g) return
		if (g.moved) {
			snap()
			return
		}
		const { x, y } = offsetAt(e)
		if (Math.hypot(x, y) < INNER) return
		const index = Math.floor(mod(angleAt(e) - rotation, 360) / SEGMENT)
		const color = COLORS[index]
		if (!color) return
		playDetent()
		pickColor(color)
		turnToMiddle(color)
	}

	function snap() {
		setSnapping(true)
		setRotation((r) => Math.round((r - SNAP_OFFSET) / SEGMENT) * SEGMENT + SNAP_OFFSET)
	}

	function onWheel(e: ReactWheelEvent) {
		e.stopPropagation()
		setSnapping(false)
		rotateBy(e.deltaY * 0.25)
		window.clearTimeout(snapTimer.current)
		snapTimer.current = window.setTimeout(snap, 160)
	}

	const size = OUTER + POP
	return (
		<div
			className="drawi-dial"
			style={{ top: centerY - size }}
			onPointerDown={(e) => e.stopPropagation()}
			onWheel={onWheel}
		>
			<DialGrip centerY={centerY} onMove={setCenterY} />
			<svg
				ref={svgRef}
				className="drawi-dial__ring"
				width={size}
				height={size * 2}
				viewBox={`${-size} ${-size} ${size} ${size * 2}`}
				role="radiogroup"
				aria-label={msg('style-panel.color')}
				onPointerDown={onRingDown}
				onPointerMove={onRingMove}
				onPointerUp={onRingUp}
				onPointerCancel={() => (gesture.current = null)}
			>
				<circle className="drawi-dial__backdrop" r={OUTER + 3} />
				<g
					className="drawi-dial__segments"
					style={{
						transform: `rotate(${rotation}deg)`,
						transition: snapping ? 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none',
					}}
				>
					{COLORS.map((color, i) => {
						const selected = color === current
						return (
							<path
								key={color}
								role="radio"
								aria-checked={selected}
								aria-label={msg(`color-style.${color}`)}
								className={selected ? 'drawi-dial__segment is-selected' : 'drawi-dial__segment'}
								d={sectorPath(i * SEGMENT, (i + 1) * SEGMENT, INNER, selected ? OUTER + POP : OUTER)}
								fill={getColorValue(palette, color, 'solid')}
							/>
						)
					})}
				</g>
				<circle
					className="drawi-dial__hub"
					r={HUB}
					fill={current ? getColorValue(palette, current, 'solid') : 'none'}
				/>
			</svg>
		</div>
	)
}

function DialGrip({ centerY, onMove }: { centerY: number; onMove(y: number): void }) {
	const drag = useRef<{ startY: number; startCenter: number } | null>(null)
	return (
		<div
			className="drawi-dial__grip"
			role="slider"
			aria-label="Move colour dial"
			aria-valuenow={Math.round(centerY)}
			onPointerDown={(e) => {
				e.stopPropagation()
				e.currentTarget.setPointerCapture(e.pointerId)
				drag.current = { startY: e.clientY, startCenter: centerY }
			}}
			onPointerMove={(e) => {
				if (drag.current) onMove(drag.current.startCenter + e.clientY - drag.current.startY)
			}}
			onPointerUp={() => (drag.current = null)}
			onPointerCancel={() => (drag.current = null)}
		>
			<GripDots />
		</div>
	)
}

/** Vertical centre of the dial, kept within the screen and remembered as a share of its height. */
function useDialPosition(): [number, (y: number) => void] {
	const clamp = (y: number) => {
		const min = OUTER + POP + GRIP_GAP + GRIP_HEIGHT + EDGE_MARGIN + safeArea('top')
		const max = window.innerHeight - OUTER - POP - EDGE_MARGIN - safeArea('bottom')
		return Math.min(max, Math.max(min, y))
	}
	const read = () => {
		const saved = Number(localStorage.getItem(POSITION_KEY))
		return clamp(saved > 0 ? saved * window.innerHeight : Infinity)
	}
	const [y, setY] = useState(read)

	useEffect(() => {
		const onResize = () => setY(read())
		window.addEventListener('resize', onResize)
		return () => window.removeEventListener('resize', onResize)
	}, [])

	return [
		y,
		(next) => {
			const clamped = clamp(next)
			setY(clamped)
			localStorage.setItem(POSITION_KEY, String(clamped / window.innerHeight))
		},
	]
}

function safeArea(side: 'top' | 'bottom') {
	const probe = document.createElement('div')
	probe.style.cssText = `position:fixed;visibility:hidden;height:env(safe-area-inset-${side})`
	document.body.appendChild(probe)
	const value = probe.getBoundingClientRect().height
	probe.remove()
	return value
}

function sectorPath(a0: number, a1: number, r0: number, r1: number) {
	const s = toRadians(a0)
	const e = toRadians(a1)
	const p = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`
	return `M${p(r1, s)} A${r1},${r1} 0 0 1 ${p(r1, e)} L${p(r0, e)} A${r0},${r0} 0 0 0 ${p(r0, s)} Z`
}

/** Which segment sits in the middle of the semicircle at `rotation`. */
function middleIndex(rotation: number) {
	return Math.floor(mod(MIDDLE - rotation, 360) / SEGMENT)
}

/** The rotation that puts `color`'s segment in the middle of the semicircle. */
function middleRotation(color: TLDefaultColorStyle) {
	const index = COLORS.indexOf(color)
	return index < 0 ? null : MIDDLE - (index + 0.5) * SEGMENT
}

function shortestDelta(from: number, to: number) {
	return mod(to - from + 180, 360) - 180
}

function mod(a: number, n: number) {
	return ((a % n) + n) % n
}

function toDegrees(rad: number) {
	return (rad * 180) / Math.PI
}

function toRadians(deg: number) {
	return (deg * Math.PI) / 180
}
