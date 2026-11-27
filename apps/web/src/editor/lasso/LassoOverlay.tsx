import { useEditor, useValue } from 'tldraw'
import { lassoPoints } from './LassoTool'

/** Draws the lasso loop in screen space, above the canvas. */
export function LassoOverlay() {
	const editor = useEditor()
	const d = useValue(
		'lasso path',
		() => {
			const points = lassoPoints.get()
			if (points.length < 2) return ''
			return (
				points
					.map((p, i) => {
						const s = editor.pageToViewport(p)
						return `${i ? 'L' : 'M'}${s.x.toFixed(1)},${s.y.toFixed(1)}`
					})
					.join('') + 'Z'
			)
		},
		[editor]
	)
	if (!d) return null
	return (
		<svg className="drawi-lasso">
			<path d={d} />
		</svg>
	)
}
