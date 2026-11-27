import {
	ArrowShapeKindStyle,
	createShapeId,
	type Editor,
	type TLArrowBindingProps,
	type TLShape,
	type TLShapeId,
} from 'tldraw'

const CONNECTABLE_EXCLUDED = new Set(['arrow', 'line', 'draw', 'ink'])

export function getConnectableSelection(editor: Editor): TLShape[] {
	return editor.getSelectedShapes().filter((s) => !CONNECTABLE_EXCLUDED.has(s.type))
}

export function canConnectSelection(editor: Editor) {
	return getConnectableSelection(editor).length >= 2
}

/**
 * Connects the first selected shape to every other selected shape with arrows
 * bound at both ends, so they follow the shapes when moved.
 */
export function connectSelectedShapes(editor: Editor) {
	const [source, ...targets] = getConnectableSelection(editor)
	if (!source || targets.length === 0) return

	const kind = editor.getStyleForNextShape(ArrowShapeKindStyle)
	const sourceCenter = editor.getShapePageBounds(source)!.center
	const arrowIds: TLShapeId[] = []

	editor.markHistoryStoppingPoint('connect shapes')
	editor.run(() => {
		for (const target of targets) {
			const targetCenter = editor.getShapePageBounds(target)!.center
			const id = createShapeId()
			arrowIds.push(id)
			editor.createShape({
				id,
				type: 'arrow',
				x: sourceCenter.x,
				y: sourceCenter.y,
				props: {
					kind,
					start: { x: 0, y: 0 },
					end: { x: targetCenter.x - sourceCenter.x, y: targetCenter.y - sourceCenter.y },
				},
			})
			bindTerminal(editor, id, source.id, 'start')
			bindTerminal(editor, id, target.id, 'end')
		}
		editor.select(...arrowIds)
	})
}

function bindTerminal(
	editor: Editor,
	arrowId: TLShapeId,
	targetId: TLShapeId,
	terminal: TLArrowBindingProps['terminal']
) {
	editor.createBinding({
		type: 'arrow',
		fromId: arrowId,
		toId: targetId,
		props: {
			terminal,
			normalizedAnchor: { x: 0.5, y: 0.5 },
			isExact: false,
			isPrecise: false,
			snap: 'none',
		} satisfies TLArrowBindingProps,
	})
}
