import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { GripDots } from '../GripDots'

const OFFSET_KEY = 'drawi:toolbar-offset'
const GRIP_WIDTH = 22
const GRIP_GAP = 6
const EDGE_MARGIN = 8
/** Releasing this close to the home spot at the bottom snaps back onto it. */
const SNAP_DISTANCE = 32
const DOUBLE_TAP_MS = 350

type Offset = { x: number; y: number }
const HOME: Offset = { x: 0, y: 0 }

/**
 * Lets the toolbar be dragged anywhere by its grip. Its home is tldraw's spot
 * at the bottom of the screen; double tapping the grip returns it there.
 *
 * The wrapper keeps tldraw's full-width box, because tldraw decides how many
 * tools fit from that width; the grip is pinned beside the visible tools.
 */
export function DraggableToolbar({ children }: { children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null)
	const [offset, setOffset] = useState<Offset>(readOffset)
	/** Ahead of `offset` while pointer moves wait to render. */
	const liveOffset = useRef(offset)
	liveOffset.current = offset
	const [animating, setAnimating] = useState(false)
	const [gripPosition, setGripPosition] = useState<{ left: number; top: number } | null>(null)
	const drag = useRef<{ pointer: Offset; start: Offset; moved: boolean } | null>(null)
	const lastTap = useRef(0)

	useLayoutEffect(() => {
		const wrapper = ref.current
		const parts = wrapper && partsOf(wrapper)
		if (!wrapper || !parts) return
		const update = () => {
			const outer = wrapper.getBoundingClientRect()
			const tools = parts.tools.getBoundingClientRect()
			setGripPosition({ left: tools.left - outer.left - GRIP_WIDTH - GRIP_GAP, top: tools.top - outer.top })
		}
		const observer = new ResizeObserver(update)
		observer.observe(wrapper)
		observer.observe(parts.inner)
		observer.observe(parts.tools)
		update()
		return () => observer.disconnect()
	}, [])

	useEffect(() => {
		localStorage.setItem(OFFSET_KEY, JSON.stringify(offset))
	}, [offset])

	useEffect(() => {
		const onResize = () => setOffset((o) => clampOffset(ref.current, o))
		onResize()
		window.addEventListener('resize', onResize)
		return () => window.removeEventListener('resize', onResize)
	}, [])

	function goHome() {
		setAnimating(true)
		setOffset(HOME)
	}

	return (
		<div
			ref={ref}
			className="drawi-toolbar"
			style={{
				transform: `translate(${offset.x}px, ${offset.y}px)`,
				transition: animating ? 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none',
			}}
			onTransitionEnd={() => setAnimating(false)}
		>
			{children}
			{gripPosition && (
				<div
					className="drawi-toolbar__grip"
					style={{ left: gripPosition.left, top: gripPosition.top, width: GRIP_WIDTH }}
					role="button"
					aria-label="Move toolbar (double tap to return it to the bottom)"
					title="Drag to move · double tap to dock"
					data-testid="toolbar.grip"
					onPointerDown={(e) => {
						e.stopPropagation()
						e.currentTarget.setPointerCapture(e.pointerId)
						setAnimating(false)
						drag.current = {
							pointer: { x: e.clientX, y: e.clientY },
							start: liveOffset.current,
							moved: false,
						}
					}}
					onPointerMove={(e) => {
						const d = drag.current
						if (!d) return
						const dx = e.clientX - d.pointer.x
						const dy = e.clientY - d.pointer.y
						if (!d.moved && Math.hypot(dx, dy) < 4) return
						d.moved = true
						liveOffset.current = clampOffset(ref.current, { x: d.start.x + dx, y: d.start.y + dy })
						setOffset(liveOffset.current)
					}}
					onPointerUp={() => {
						const d = drag.current
						drag.current = null
						if (!d) return
						if (d.moved) {
							lastTap.current = 0
							if (Math.hypot(liveOffset.current.x, liveOffset.current.y) <= SNAP_DISTANCE) goHome()
							return
						}
						const now = performance.now()
						if (now - lastTap.current < DOUBLE_TAP_MS) {
							lastTap.current = 0
							goHome()
						} else {
							lastTap.current = now
						}
					}}
					onPointerCancel={() => (drag.current = null)}
				>
					<GripDots />
				</div>
			)}
		</div>
	)
}

/**
 * `inner` also holds the row above the tools that some tools add (the tool
 * lock button), so the grip lines up with the `tools` pill itself.
 */
function partsOf(wrapper: HTMLElement) {
	const inner = wrapper.querySelector<HTMLElement>('.tlui-main-toolbar__inner')
	const tools = wrapper.querySelector<HTMLElement>('.tlui-main-toolbar__tools')
	return inner && tools ? { inner, tools } : null
}

function readOffset(): Offset {
	try {
		const saved = JSON.parse(localStorage.getItem(OFFSET_KEY) ?? '') as Offset
		if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) return saved
	} catch {
		// Nothing saved yet.
	}
	return HOME
}

/** Keeps the grip and the tools on screen; the home spot is always allowed. */
function clampOffset(wrapper: HTMLElement | null, next: Offset): Offset {
	const parts = wrapper && partsOf(wrapper)
	if (!wrapper || !parts) return next
	const current = new DOMMatrixReadOnly(getComputedStyle(wrapper).transform)
	const inner = parts.inner.getBoundingClientRect()
	const tools = parts.tools.getBoundingClientRect()
	const home = {
		left: tools.left - GRIP_WIDTH - GRIP_GAP - current.m41,
		right: Math.max(inner.right, tools.right) - current.m41,
		top: inner.top - current.m42,
		bottom: tools.bottom - current.m42,
	}
	return {
		x: clamp(next.x, EDGE_MARGIN - home.left, window.innerWidth - EDGE_MARGIN - home.right),
		y: clamp(next.y, EDGE_MARGIN - home.top, window.innerHeight - EDGE_MARGIN - home.bottom),
	}
}

function clamp(n: number, min: number, max: number) {
	return Math.min(Math.max(max, 0), Math.max(Math.min(min, 0), n))
}
