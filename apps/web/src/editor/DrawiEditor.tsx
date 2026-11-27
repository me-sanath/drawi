import { getAssetUrlsByImport } from '@tldraw/assets/imports.vite'
import { useCallback, useMemo, type ComponentType } from 'react'
import { ArrowShapeKindStyle, Tldraw, type Editor, type TLAssetStore } from 'tldraw'
import 'tldraw/tldraw.css'
import { InkShapeUtil } from './ink/InkShapeUtil'
import { InkTool } from './ink/InkTool'
import { LassoTool, installLassoHandoff } from './lasso/LassoTool'
import { themes } from './theme'
import { components, uiOverrides } from './ui'

const assetUrls = getAssetUrlsByImport()
const shapeUtils = [InkShapeUtil]
const tools = [InkTool, LassoTool]

export function DrawiEditor({
	persistenceKey,
	assets,
	TopPanel,
	onMount,
}: {
	persistenceKey: string
	assets?: TLAssetStore
	TopPanel?: ComponentType
	onMount?(editor: Editor): (() => void) | void
}) {
	const editorComponents = useMemo(() => (TopPanel ? { ...components, TopPanel } : components), [TopPanel])

	const handleMount = useCallback(
		(editor: Editor) => {
			editor.setStyleForNextShapes(ArrowShapeKindStyle, 'elbow')
			if (import.meta.env.DEV) Object.assign(window, { editor })
			const removeLassoHandoff = installLassoHandoff(editor)
			const cleanup = onMount?.(editor)
			return () => {
				removeLassoHandoff()
				cleanup?.()
			}
		},
		[onMount]
	)

	return (
		<div className="drawi-app">
			<Tldraw
				persistenceKey={persistenceKey}
				licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY}
				assetUrls={assetUrls}
				assets={assets}
				maxImageDimension={2048}
				maxAssetSize={20 * 1024 * 1024}
				shapeUtils={shapeUtils}
				tools={tools}
				themes={themes}
				overrides={uiOverrides}
				components={editorComponents}
				onMount={handleMount}
			/>
		</div>
	)
}
