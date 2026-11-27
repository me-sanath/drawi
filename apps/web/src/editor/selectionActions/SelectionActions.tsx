import { useLayoutEffect, useRef, useState } from 'react'
import {
	stopEventPropagation,
	TldrawUiButton,
	TldrawUiButtonIcon,
	useActions,
	useEditor,
	useTranslation,
	useValue,
} from 'tldraw'

/** Clears the selection's corner handles. */
const GAP = 16
const EDGE_MARGIN = 8

/**
 * Delete and duplicate buttons beside the selection, shown while it sits idle
 * (after the select tool or the lasso) and hidden while shapes or the camera move.
 */
export function SelectionActions() {
	const editor = useEditor()
	const actions = useActions()
	const msg = useTranslation()
	const ref = useRef<HTMLDivElement>(null)
	const [size, setSize] = useState({ width: 96, height: 44 })

	const bounds = useValue(
		'selection actions bounds',
		() => {
			if (!editor.isIn('select.idle') || editor.getIsReadonly()) return null
			if (editor.getEditingShapeId() || editor.getCameraState() === 'moving') return null
			const selection = editor.getSelectionScreenBounds()
			if (!selection) return null
			const viewport = editor.getViewportScreenBounds()
			return {
				minX: selection.minX - viewport.x,
				maxX: selection.maxX - viewport.x,
				minY: selection.minY - viewport.y,
				viewportWidth: viewport.width,
				viewportHeight: viewport.height,
			}
		},
		[editor]
	)

	useLayoutEffect(() => {
		const el = ref.current
		if (!el) return
		const observer = new ResizeObserver(() => setSize({ width: el.offsetWidth, height: el.offsetHeight }))
		observer.observe(el)
		return () => observer.disconnect()
	}, [bounds === null])

	if (!bounds) return null

	const fitsRight = bounds.maxX + GAP + size.width <= bounds.viewportWidth - EDGE_MARGIN
	const x = fitsRight ? bounds.maxX + GAP : bounds.minX - GAP - size.width
	const left = clamp(x, EDGE_MARGIN, bounds.viewportWidth - size.width - EDGE_MARGIN)
	const top = clamp(bounds.minY, EDGE_MARGIN, bounds.viewportHeight - size.height - EDGE_MARGIN)

	return (
		<div
			ref={ref}
			className="drawi-selection-actions"
			style={{ transform: `translate(${left}px, ${top}px)` }}
			onPointerDown={stopEventPropagation}
			onPointerUp={stopEventPropagation}
		>
			<TldrawUiButton
				type="icon"
				title={msg('action.delete')}
				data-testid="selection-actions.delete"
				onClick={() => actions['delete']!.onSelect('quick-actions')}
			>
				<TldrawUiButtonIcon icon="trash" />
			</TldrawUiButton>
			<div className="drawi-selection-actions__divider" />
			<TldrawUiButton
				type="icon"
				title={msg('action.duplicate')}
				data-testid="selection-actions.duplicate"
				onClick={() => actions['duplicate']!.onSelect('quick-actions')}
			>
				<TldrawUiButtonIcon icon="duplicate" />
			</TldrawUiButton>
		</div>
	)
}

function clamp(n: number, min: number, max: number) {
	return Math.min(max, Math.max(min, n))
}
