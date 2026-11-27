import { inkSvgPath, type InkPoint } from '@drawi/ink'
import { useEffect, useRef } from 'react'
import { useEditor, type Editor } from 'tldraw'

interface LiveStrokeStyle {
	color: string
	/** Diameter in CSS pixels at the current zoom. */
	width: number
	isPen: boolean
}

/**
 * Draws the stroke that is still being drawn on a canvas in front of the
 * tldraw canvas, so input never waits on the store or React.
 * Points are in CSS pixels relative to the editor container.
 */
export class LiveInkRenderer {
	private ctx: CanvasRenderingContext2D | null = null
	private style: LiveStrokeStyle | null = null
	private points: readonly InkPoint[] = []
	private preview: readonly InkPoint[] = []
	private frame = 0
	private pendingClear = 0

	attach(canvas: HTMLCanvasElement) {
		this.ctx = canvas.getContext('2d', { desynchronized: true })
	}

	detach() {
		cancelAnimationFrame(this.frame)
		cancelAnimationFrame(this.pendingClear)
		this.ctx = null
	}

	begin(style: LiveStrokeStyle) {
		cancelAnimationFrame(this.pendingClear)
		this.style = style
		this.points = []
		this.preview = []
		this.schedule()
	}

	update(points: readonly InkPoint[], preview: readonly InkPoint[]) {
		this.points = points
		this.preview = preview
		this.schedule()
	}

	/** Clears once the committed shape has had a chance to paint, to avoid a blank frame. */
	endAfterCommit() {
		this.preview = []
		this.schedule()
		this.pendingClear = requestAnimationFrame(() => {
			this.pendingClear = requestAnimationFrame(() => this.cancel())
		})
	}

	cancel() {
		cancelAnimationFrame(this.frame)
		this.style = null
		this.points = []
		this.preview = []
		this.clearCanvas()
	}

	private schedule() {
		if (this.frame) return
		this.frame = requestAnimationFrame(() => {
			this.frame = 0
			this.draw()
		})
	}

	private clearCanvas() {
		const ctx = this.ctx
		if (!ctx) return
		ctx.save()
		ctx.setTransform(1, 0, 0, 1, 0, 0)
		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
		ctx.restore()
	}

	private draw() {
		this.clearCanvas()
		const { ctx, style } = this
		if (!ctx || !style || this.points.length === 0) return
		const all = this.preview.length ? [...this.points, ...this.preview] : this.points
		const d = inkSvgPath(all, { size: style.width, isPen: style.isPen, complete: false })
		if (!d) return
		ctx.fillStyle = style.color
		ctx.fill(new Path2D(d))
	}
}

const renderers = new WeakMap<Editor, LiveInkRenderer>()

export function getLiveInkRenderer(editor: Editor): LiveInkRenderer {
	let renderer = renderers.get(editor)
	if (!renderer) {
		renderer = new LiveInkRenderer()
		renderers.set(editor, renderer)
	}
	return renderer
}

export function LiveInkLayer() {
	const editor = useEditor()
	const ref = useRef<HTMLCanvasElement>(null)

	useEffect(() => {
		const canvas = ref.current
		if (!canvas) return
		const renderer = getLiveInkRenderer(editor)
		renderer.attach(canvas)

		const resize = () => {
			const rect = canvas.getBoundingClientRect()
			const dpr = window.devicePixelRatio || 1
			canvas.width = Math.round(rect.width * dpr)
			canvas.height = Math.round(rect.height * dpr)
			canvas.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
		}
		resize()
		const observer = new ResizeObserver(resize)
		observer.observe(canvas)

		return () => {
			observer.disconnect()
			renderer.detach()
		}
	}, [editor])

	return <canvas ref={ref} className="drawi-live-ink" />
}
