import {
	ArrowToolbarItem,
	AssetToolbarItem,
	DefaultMainMenu,
	DefaultMainMenuContent,
	DefaultStylePanel,
	DefaultStylePanelContent,
	DefaultToolbar,
	EraserToolbarItem,
	HandToolbarItem,
	HighlightToolbarItem,
	RectangleToolbarItem,
	SelectToolbarItem,
	StylePanelArrowKindPicker,
	StylePanelArrowheadPicker,
	StylePanelDashPicker,
	StylePanelFillPicker,
	StylePanelFontPicker,
	StylePanelGeoShapePicker,
	StylePanelLabelAlignPicker,
	StylePanelOpacityPicker,
	StylePanelSection,
	StylePanelSizePicker,
	StylePanelSplinePicker,
	StylePanelTextAlignPicker,
	TextToolbarItem,
	TldrawUiInFrontOfTheCanvas,
	TldrawUiMenuCheckboxItem,
	TldrawUiMenuGroup,
	TldrawUiSlider,
	ToolbarItem,
	useEditor,
	useToasts,
	useValue,
	type TLComponents,
	type TLUiOverrides,
	type TLUiStylePanelProps,
} from 'tldraw'
import { useSyncExternalStore } from 'react'
import { isIPad } from '../lib/device'
import {
	enterFullscreen,
	exitFullscreen,
	isFullscreen,
	isFullscreenSupported,
	isStandalone,
	subscribeToFullscreen,
} from '../lib/fullscreen'
import { SelectionActions } from './selectionActions/SelectionActions'
import { DraggableToolbar } from './toolbar/DraggableToolbar'
import { ColorDial } from './colorDial/ColorDial'
import { dialSoundsEnabled, setDialSoundsEnabled } from './colorDial/dialSounds'
import { canConnectSelection, connectSelectedShapes } from './connect'
import { InkDebugHud } from './ink/InkDebugHud'
import { LiveInkLayer } from './ink/LiveInkLayer'
import { LassoOverlay } from './lasso/LassoOverlay'
import { endLassoSelection, showLassoSelection } from './lasso/LassoTool'
import { inkSmoothing, setInkSmoothing } from './ink/inkSettings'
import { fontTranslations } from './theme'

const SMOOTHING_STEPS = 10

export const uiOverrides: TLUiOverrides = {
	tools(editor, tools) {
		const { draw, line, select, ...rest } = tools
		return {
			...rest,
			select: {
				...select!,
				onSelect(source) {
					endLassoSelection(editor)
					select!.onSelect(source)
				},
			},
			// drawi has no line tool in its toolbar; `l` goes to the lasso instead.
			line: { ...line!, kbd: undefined },
			lasso: {
				id: 'lasso',
				label: 'drawi.tool.lasso',
				icon: <div className="tlui-icon drawi-icon-lasso" />,
				kbd: 'l',
				onSelect() {
					if (editor.getSelectedShapeIds().length) showLassoSelection(editor)
					else editor.setCurrentTool('lasso')
				},
			},
			ink: {
				...draw!,
				id: 'ink',
				label: 'drawi.tool.pen',
				onSelect() {
					editor.setCurrentTool('ink')
				},
			},
		}
	},
	actions(editor, actions) {
		return {
			...actions,
			'drawi.connect': {
				id: 'drawi.connect',
				label: 'drawi.action.connect',
				kbd: 'c',
				icon: 'tool-arrow',
				isAvailable: canConnectSelection,
				onSelect() {
					connectSelectedShapes(editor)
				},
			},
		}
	},
	translations: {
		en: {
			...fontTranslations,
			'drawi.tool.pen': 'Pen',
			'drawi.tool.lasso': 'Lasso select',
			'drawi.action.connect': 'Connect selected',
			'drawi.smoothing': 'Smoothing',
			'drawi.fullscreen': 'Full screen',
			'drawi.dial-sounds': 'Colour dial sounds',
			'tool.rectangle': 'Card',
		},
	},
}

function Toolbar() {
	return (
		<DraggableToolbar>
			<DefaultToolbar maxItems={10} maxSizePx={580}>
				<SelectToolbarItem />
				<ToolbarItem tool="lasso" />
				<HandToolbarItem />
				<ToolbarItem tool="ink" />
				<HighlightToolbarItem />
				<EraserToolbarItem />
				<TextToolbarItem />
				<RectangleToolbarItem />
				<ArrowToolbarItem />
				<AssetToolbarItem />
			</DefaultToolbar>
		</DraggableToolbar>
	)
}

function StylePanel(props: TLUiStylePanelProps) {
	const editor = useEditor()
	const showSmoothing = useValue('show ink smoothing', () => editor.getCurrentToolId() === 'ink', [editor])
	const smoothing = useValue('ink smoothing', () => inkSmoothing.get(), [])

	return (
		<DefaultStylePanel {...props}>
			{isIPad ? <StylePanelContentWithoutColor /> : <DefaultStylePanelContent />}
			{showSmoothing && (
				<StylePanelSection>
					<TldrawUiSlider
						steps={SMOOTHING_STEPS}
						value={Math.round(smoothing * SMOOTHING_STEPS)}
						label="drawi.smoothing"
						title="Pen smoothing"
						onValueChange={(v) => setInkSmoothing(v / SMOOTHING_STEPS)}
					/>
				</StylePanelSection>
			)}
		</DefaultStylePanel>
	)
}

/** tldraw's default panel minus the colour grid, which lives in the colour dial instead. */
function StylePanelContentWithoutColor() {
	return (
		<>
			<StylePanelSection>
				<StylePanelOpacityPicker />
			</StylePanelSection>
			<StylePanelSection>
				<StylePanelFillPicker />
				<StylePanelDashPicker />
				<StylePanelSizePicker />
			</StylePanelSection>
			<StylePanelSection>
				<StylePanelFontPicker />
				<StylePanelTextAlignPicker />
				<StylePanelLabelAlignPicker />
			</StylePanelSection>
			<StylePanelSection>
				<StylePanelGeoShapePicker />
				<StylePanelArrowKindPicker />
				<StylePanelArrowheadPicker />
				<StylePanelSplinePicker />
			</StylePanelSection>
		</>
	)
}

function InFrontOfTheCanvas() {
	return (
		<>
			<LiveInkLayer />
			{isIPad && <ColorDial />}
			<LassoOverlay />
			<SelectionActions />
			<InkDebugHud />
			<TldrawUiInFrontOfTheCanvas />
		</>
	)
}

function MainMenu() {
	const fullscreen = useSyncExternalStore(subscribeToFullscreen, isFullscreen)
	const dialSounds = useValue('dial sounds', () => dialSoundsEnabled.get(), [])
	const { addToast } = useToasts()

	async function toggleFullscreen() {
		if (isFullscreen()) return exitFullscreen()
		if (isFullscreenSupported() && (await enterFullscreen())) return
		addToast({
			id: 'drawi-fullscreen-unavailable',
			severity: 'info',
			title: 'Full screen isn’t available here',
			description: isStandalone()
				? 'iPadOS doesn’t allow full screen in apps opened from the Home Screen. Open drawi in Safari to use it.'
				: 'This browser didn’t allow drawi to go full screen.',
		})
	}

	return (
		<DefaultMainMenu>
			{(isFullscreenSupported() || isIPad) && (
				<TldrawUiMenuGroup id="drawi-screen">
					<TldrawUiMenuCheckboxItem
						id="drawi-fullscreen"
						label="drawi.fullscreen"
						readonlyOk
						checked={fullscreen}
						onSelect={toggleFullscreen}
					/>
					{isIPad && (
						<TldrawUiMenuCheckboxItem
							id="drawi-dial-sounds"
							label="drawi.dial-sounds"
							readonlyOk
							checked={dialSounds}
							onSelect={() => setDialSoundsEnabled(!dialSoundsEnabled.get())}
						/>
					)}
				</TldrawUiMenuGroup>
			)}
			<DefaultMainMenuContent />
		</DefaultMainMenu>
	)
}

export const components: TLComponents = {
	MainMenu,
	Toolbar,
	StylePanel,
	InFrontOfTheCanvas,
}
