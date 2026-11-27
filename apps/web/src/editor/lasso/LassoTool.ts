import { StateNode, Vec, atom, pointInPolygon, react, type Editor, type TLShapeId } from 'tldraw'

/** The loop being drawn, in page coordinates. Empty when not lassoing. */
export const lassoPoints = atom<Vec[]>('lasso points', [])

/** A shape is picked when at least this share of it falls inside the loop. */
const MIN_INSIDE = 0.5

/**
 * Freehand selection: draw a loop around strokes or shapes to select them.
 * The result is handed to the select tool (which is what draws selection
 * handles and handles moving, resizing and styling) while the toolbar keeps
 * showing the lasso; pressing outside the selection starts a new loop.
 */
export class LassoTool extends StateNode {
	static override id = 'lasso'
	static override initial = 'idle'
	static override children() {
		return [LassoIdle, Lassoing]
	}
}

class LassoIdle extends StateNode {
	static override id = 'idle'

	override onEnter() {
		this.editor.setCursor({ type: 'cross', rotation: 0 })
	}

	override onPointerDown() {
		this.parent.transition('lassoing')
	}

	override onCancel() {
		this.editor.setCurrentTool('select')
	}
}

class Lassoing extends StateNode {
	static override id = 'lassoing'
	private points: Vec[] = []
	private keep: TLShapeId[] = []

	override onEnter() {
		this.points = [this.editor.inputs.getCurrentPagePoint().clone()]
		this.keep = this.editor.inputs.getShiftKey() ? this.editor.getSelectedShapeIds() : []
		lassoPoints.set(this.points)
	}

	override onPointerMove() {
		const point = this.editor.inputs.getCurrentPagePoint()
		const last = this.points[this.points.length - 1]!
		if (Vec.Dist(point, last) * this.editor.getZoomLevel() < 2) return
		this.points = [...this.points, point.clone()]
		lassoPoints.set(this.points)
	}

	override onPointerUp() {
		this.complete()
	}

	override onComplete() {
		this.complete()
	}

	override onCancel() {
		this.parent.transition('idle')
	}

	override onInterrupt() {
		this.parent.transition('idle')
	}

	override onExit() {
		lassoPoints.set([])
	}

	private complete() {
		const isTap = loopLength(this.points) * this.editor.getZoomLevel() < 8
		const picked = isTap ? [] : getShapesInLasso(this.editor, this.points)
		this.editor.setSelectedShapes([...new Set([...this.keep, ...picked])])
		if (this.editor.getSelectedShapeIds().length) showLassoSelection(this.editor)
		else this.parent.transition('idle')
	}
}

/** True while the select tool is showing a lasso selection on the lasso's behalf. */
const lassoSelectionActive = atom('lasso selection active', false)

/** Shows the current selection with the select tool while the toolbar still says lasso. */
export function showLassoSelection(editor: Editor) {
	editor.run(() => {
		lassoSelectionActive.set(true)
		editor.setCurrentTool('select.idle')
	})
}

export function endLassoSelection(editor: Editor) {
	lassoSelectionActive.set(false)
	editor.getStateDescendant('select')?.setCurrentToolIdMask(undefined)
}

/**
 * While a lasso selection is showing, keeps the toolbar on lasso and sends a
 * press outside the selection (or with nothing selected) back to the lasso
 * tool instead of starting a box selection.
 */
export function installLassoHandoff(editor: Editor) {
	const onBeforeEvent: Parameters<typeof editor.on<'before-event'>>[1] = (info) => {
		if (info.type !== 'pointer' || info.name !== 'pointer_down' || info.button === 2) return
		if (!lassoSelectionActive.get() || !editor.isIn('select.idle')) return
		if (info.target === 'selection' || info.target === 'handle') return
		const bounds = editor.getSelectionPageBounds()
		if (editor.getSelectedShapeIds().length && bounds?.containsPoint(editor.screenToPage(info.point))) return
		endLassoSelection(editor)
		editor.setCurrentTool('lasso')
	}
	editor.on('before-event', onBeforeEvent)

	// The select tool clears its toolbar mask whenever it returns to idle, so keep re-applying it.
	const stopMasking = react('lasso toolbar mask', () => {
		const tool = editor.getCurrentTool()
		if (tool.id !== 'select') {
			lassoSelectionActive.set(false)
			return
		}
		if (lassoSelectionActive.get() && tool.getCurrentToolIdMask() !== 'lasso') tool.setCurrentToolIdMask('lasso')
	})

	return () => {
		editor.off('before-event', onBeforeEvent)
		stopMasking()
	}
}

export function getShapesInLasso(editor: Editor, loop: Vec[]): TLShapeId[] {
	if (loop.length < 3) return []
	const loopBounds = boundsOf(loop)
	const picked = new Set<TLShapeId>()

	for (const shape of editor.getCurrentPageShapes()) {
		if (editor.isShapeHidden(shape) || editor.isShapeOrAncestorLocked(shape)) continue
		if (editor.isShapeOfType(shape, 'group') || editor.isShapeOfType(shape, 'frame')) continue
		const pageBounds = editor.getShapePageBounds(shape)
		if (!pageBounds || !overlaps(loopBounds, pageBounds)) continue

		const transform = editor.getShapePageTransform(shape)
		const samples = transform.applyToPoints(editor.getShapeGeometry(shape).vertices)
		if (samples.length < 8) samples.push(pageBounds.center)
		const inside = samples.filter((p) => pointInPolygon(p, loop)).length
		if (inside / samples.length >= MIN_INSIDE) {
			picked.add(editor.getOutermostSelectableShape(shape).id)
		}
	}
	return [...picked]
}

function loopLength(points: Vec[]) {
	let length = 0
	for (let i = 1; i < points.length; i++) length += Vec.Dist(points[i - 1]!, points[i]!)
	return length
}

function boundsOf(points: Vec[]) {
	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
	for (const p of points) {
		minX = Math.min(minX, p.x)
		minY = Math.min(minY, p.y)
		maxX = Math.max(maxX, p.x)
		maxY = Math.max(maxY, p.y)
	}
	return { minX, minY, maxX, maxY }
}

function overlaps(a: ReturnType<typeof boundsOf>, b: { minX: number; minY: number; maxX: number; maxY: number }) {
	return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
}
