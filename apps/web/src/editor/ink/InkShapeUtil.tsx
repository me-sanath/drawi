import { decodeInkPoints, inkSvgPath, type InkPoint } from '@drawi/ink'
import {
	Circle2d,
	DefaultColorStyle,
	DefaultSizeStyle,
	Polyline2d,
	SVGContainer,
	ShapeUtil,
	T,
	Vec,
	getColorValue,
	getDisplayValues,
	type RecordProps,
	type ShapeOptionsWithDisplayValues,
	type TLDefaultColorStyle,
	type TLDefaultSizeStyle,
	type TLResizeInfo,
	type TLShape,
} from 'tldraw'

export const INK_SHAPE_TYPE = 'ink'

declare module '@tldraw/tlschema' {
	interface TLGlobalShapePropsMap {
		[INK_SHAPE_TYPE]: InkShapeProps
	}
}

export interface InkShapeProps {
	color: TLDefaultColorStyle
	size: TLDefaultSizeStyle
	/** Float32 [x, y, pressure] triples relative to the shape origin, see `encodeInkPoints`. */
	points: string
	isPen: boolean
	scaleX: number
	scaleY: number
}

export type InkShape = TLShape<typeof INK_SHAPE_TYPE>

/** Stroke diameters in page units. */
export const INK_SIZES: Record<TLDefaultSizeStyle, number> = { s: 2.5, m: 4, l: 7, xl: 12 }

interface InkDisplayValues {
	strokeColor: string
	strokeWidth: number
}

const decodeCache = new WeakMap<InkShapeProps, InkPoint[]>()

export function getInkPoints(shape: InkShape): InkPoint[] {
	let points = decodeCache.get(shape.props)
	if (!points) {
		const { scaleX, scaleY } = shape.props
		points = decodeInkPoints(shape.props.points).map((p) => ({
			x: p.x * scaleX,
			y: p.y * scaleY,
			pressure: p.pressure,
		}))
		decodeCache.set(shape.props, points)
	}
	return points
}

const pathCache = new WeakMap<InkShapeProps, { width: number; d: string }>()

function getInkPath(shape: InkShape, strokeWidth: number) {
	const cached = pathCache.get(shape.props)
	if (cached && cached.width === strokeWidth) return cached.d
	const d = inkSvgPath(getInkPoints(shape), {
		size: strokeWidth,
		isPen: shape.props.isPen,
		complete: true,
	})
	pathCache.set(shape.props, { width: strokeWidth, d })
	return d
}

export class InkShapeUtil extends ShapeUtil<InkShape> {
	static override type = INK_SHAPE_TYPE
	static override props: RecordProps<InkShape> = {
		color: DefaultColorStyle,
		size: DefaultSizeStyle,
		points: T.string,
		isPen: T.boolean,
		scaleX: T.nonZeroNumber,
		scaleY: T.nonZeroNumber,
	}

	override options: ShapeOptionsWithDisplayValues<InkShape, InkDisplayValues> = {
		getDefaultDisplayValues(_editor, shape, theme, colorMode) {
			return {
				strokeColor: getColorValue(theme.colors[colorMode], shape.props.color, 'solid'),
				strokeWidth: INK_SIZES[shape.props.size],
			}
		},
		getCustomDisplayValues() {
			return {}
		},
	}

	override getDefaultProps(): InkShapeProps {
		return { color: 'black', size: 'm', points: '', isPen: false, scaleX: 1, scaleY: 1 }
	}

	override canEdit() {
		return false
	}

	override hideResizeHandles(shape: InkShape) {
		return isDot(shape)
	}

	override hideRotateHandle(shape: InkShape) {
		return isDot(shape)
	}

	override getGeometry(shape: InkShape) {
		const points = getInkPoints(shape)
		const r = getDisplayValues(this, shape).strokeWidth / 2
		if (points.length < 2 || isDot(shape)) {
			const p = points[0] ?? { x: 0, y: 0 }
			return new Circle2d({ x: p.x - r, y: p.y - r, radius: r, isFilled: true })
		}
		return new Polyline2d({ points: points.map((p) => new Vec(p.x, p.y)) })
	}

	override component(shape: InkShape) {
		const { strokeColor, strokeWidth } = getDisplayValues(this, shape)
		return (
			<SVGContainer>
				<path d={getInkPath(shape, strokeWidth)} fill={strokeColor} />
			</SVGContainer>
		)
	}

	override getIndicatorPath(shape: InkShape) {
		return new Path2D(getInkPath(shape, getDisplayValues(this, shape).strokeWidth))
	}

	override toSvg(shape: InkShape, ctx: { colorMode: 'light' | 'dark' }) {
		const { strokeColor, strokeWidth } = getDisplayValues(this, shape, ctx.colorMode)
		return <path d={getInkPath(shape, strokeWidth)} fill={strokeColor} />
	}

	override onResize(shape: InkShape, info: TLResizeInfo<InkShape>) {
		const scaleX = info.scaleX * shape.props.scaleX
		const scaleY = info.scaleY * shape.props.scaleY
		if (scaleX === 0 || scaleY === 0) return
		return { props: { scaleX, scaleY } }
	}
}

function isDot(shape: InkShape) {
	const points = getInkPoints(shape)
	if (points.length > 3) return false
	const a = points[0]
	const b = points[points.length - 1]
	return !a || !b || Math.hypot(a.x - b.x, a.y - b.y) < INK_SIZES[shape.props.size]
}
