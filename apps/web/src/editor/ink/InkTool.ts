import {
	InkInputMonitor,
	InkStabilizer,
	encodeInkPoints,
	orderInkSamples,
	simplifyInk,
	stabilizerOptionsForSmoothing,
	type InkPoint,
	type InkSample,
	type StabilizerOptions,
} from '@drawi/ink'
import {
	DefaultColorStyle,
	DefaultSizeStyle,
	StateNode,
	createShapeId,
	getColorValue,
	type Editor,
	type TLPointerEventInfo,
} from 'tldraw'
import { INK_SHAPE_TYPE, INK_SIZES } from './InkShapeUtil'
import { getLiveInkRenderer } from './LiveInkLayer'
import { inkDebugEnabled, lastInkStats } from './inkDebug'
import { inkSmoothing } from './inkSettings'

/** Screen-pixel tolerance for dropping redundant points on commit. */
const SIMPLIFY_TOLERANCE_PX = 0.2

export class InkTool extends StateNode {
	static override id = 'ink'
	static override initial = 'idle'
	static override children() {
		return [InkIdle, InkDrawing]
	}
	override shapeType = INK_SHAPE_TYPE
}

class InkIdle extends StateNode {
	static override id = 'idle'

	override onEnter() {
		this.editor.setCursor({ type: 'cross', rotation: 0 })
	}

	override onPointerDown(info: TLPointerEventInfo) {
		this.parent.transition('drawing', info)
	}

	override onCancel() {
		this.editor.setCurrentTool('select')
	}
}

class InkDrawing extends StateNode {
	static override id = 'drawing'
	private stroke: ActiveStroke | null = null

	override onEnter(info: TLPointerEventInfo) {
		this.stroke = new ActiveStroke(this.editor, info)
	}

	override onPointerUp() {
		this.stroke?.commit()
		this.parent.transition('idle')
	}

	override onInterrupt() {
		this.stroke?.commit()
		this.parent.transition('idle')
	}

	override onCancel() {
		this.stroke?.discard()
		this.parent.transition('idle')
	}

	override onExit() {
		this.stroke?.dispose()
		this.stroke = null
	}
}

/**
 * Owns one stroke from pointer down to pointer up. Reads pointer events
 * directly from the DOM because tldraw does not forward coalesced events on
 * iOS, which is where Apple Pencil's 240 Hz samples come from.
 */
class ActiveStroke {
	private readonly pointerId: number
	private readonly isPen: boolean
	private readonly origin: { left: number; top: number }
	private readonly options: StabilizerOptions = stabilizerOptionsForSmoothing(inkSmoothing.get())
	private readonly stabilizer = new InkStabilizer(this.options)
	private readonly monitor = new InkInputMonitor()
	private readonly downSample: InkSample
	/** Every sample after pointer down, as delivered, for rebuilding the stroke if any arrived out of order. */
	private readonly received: InkSample[] = []
	private readonly renderer
	private readonly color
	private readonly size
	private done = false

	constructor(
		private readonly editor: Editor,
		info: TLPointerEventInfo
	) {
		this.pointerId = info.pointerId
		this.isPen = info.isPen
		const rect = editor.getContainer().getBoundingClientRect()
		this.origin = { left: rect.left, top: rect.top }
		this.color = editor.getStyleForNextShape(DefaultColorStyle)
		this.size = editor.getStyleForNextShape(DefaultSizeStyle)

		this.renderer = getLiveInkRenderer(editor)
		const theme = editor.getCurrentTheme()
		this.renderer.begin({
			color: getColorValue(theme.colors[editor.getColorMode()], this.color, 'solid'),
			width: INK_SIZES[this.size] * editor.getZoomLevel(),
			isPen: this.isPen,
		})

		this.downSample = {
			x: info.point.x - this.origin.left,
			y: info.point.y - this.origin.top,
			pressure: this.pressureOf(info.point.z ?? 0.5),
			t: performance.now(),
		}
		this.stabilizer.push(this.downSample)
		this.renderer.update(this.stabilizer.getPoints(), [])

		window.addEventListener('pointermove', this.onPointerMove, { capture: true, passive: true })
	}

	private onPointerMove = (e: PointerEvent) => {
		if (e.pointerId !== this.pointerId) return
		this.monitor.event()
		const coalesced = e.getCoalescedEvents?.()
		for (const ce of coalesced && coalesced.length > 0 ? coalesced : [e]) {
			const sample = this.toSample(ce)
			this.received.push(sample)
			if (this.monitor.accept(sample, ce.pressure)) this.stabilizer.push(sample)
		}
		const predicted = e.getPredictedEvents?.() ?? []
		const lastPredicted = predicted[predicted.length - 1]
		this.renderer.update(
			this.stabilizer.getPoints(),
			lastPredicted ? [this.stabilizer.peek(this.toSample(lastPredicted))] : []
		)
	}

	private toSample(e: PointerEvent): InkSample {
		return {
			x: e.clientX - this.origin.left,
			y: e.clientY - this.origin.top,
			pressure: this.pressureOf(e.pressure),
			t: e.timeStamp,
		}
	}

	private pressureOf(raw: number) {
		return this.isPen ? Math.max(0.05, raw) : 0.5
	}

	commit() {
		if (this.done) return
		this.done = true
		this.removeListeners()

		const rebuilt = this.monitor.stats.outOfOrder > 0
		if (inkDebugEnabled.get()) lastInkStats.set({ ...this.monitor.stats, rebuilt })
		const screenPoints = simplifyInk(rebuilt ? this.rebuildInOrder() : this.stabilizer.finish(), SIMPLIFY_TOLERANCE_PX)
		const first = screenPoints[0]
		if (!first) {
			this.renderer.cancel()
			return
		}

		const pagePoints: InkPoint[] = screenPoints.map((p) => {
			const page = this.editor.screenToPage({ x: p.x + this.origin.left, y: p.y + this.origin.top })
			return { x: page.x, y: page.y, pressure: p.pressure }
		})
		const origin = pagePoints[0]!

		this.editor.markHistoryStoppingPoint('ink stroke')
		this.editor.createShape({
			id: createShapeId(),
			type: INK_SHAPE_TYPE,
			x: origin.x,
			y: origin.y,
			props: {
				color: this.color,
				size: this.size,
				isPen: this.isPen,
				points: encodeInkPoints(
					pagePoints.map((p) => ({ x: p.x - origin.x, y: p.y - origin.y, pressure: p.pressure }))
				),
				scaleX: 1,
				scaleY: 1,
			},
		})
		this.renderer.endAfterCommit()
	}

	private rebuildInOrder() {
		const stabilizer = new InkStabilizer(this.options)
		stabilizer.push(this.downSample)
		for (const sample of orderInkSamples(this.received)) stabilizer.push(sample)
		return stabilizer.finish()
	}

	discard() {
		if (this.done) return
		this.done = true
		this.removeListeners()
		this.renderer.cancel()
	}

	dispose() {
		if (!this.done) this.discard()
	}

	private removeListeners() {
		window.removeEventListener('pointermove', this.onPointerMove, { capture: true })
	}
}
