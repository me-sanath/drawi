import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// iPadOS only exposes coalesced Pencil events (and service workers) in secure contexts.
const https = process.env.DRAWI_HTTPS === '1'

export default defineConfig({
	optimizeDeps: {
		// Its `?url` asset imports can't be pre-bundled; serve them through Vite directly.
		exclude: ['@tldraw/assets'],
	},
	plugins: [
		...(https ? [basicSsl()] : []),
		react(),
		VitePWA({
			registerType: 'autoUpdate',
			includeAssets: ['icon.svg', 'logo.svg', 'apple-touch-icon.png'],
			manifest: {
				name: 'drawi',
				short_name: 'drawi',
				description: 'Structured drawing canvas for iPad and web',
				display: 'standalone',
				orientation: 'any',
				background_color: '#FBFAF7',
				theme_color: '#FBFAF7',
				icons: [
					{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
					{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
					{ src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
					{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
				],
			},
			workbox: {
				globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
				// tldraw's own fonts are replaced by the drawi theme and never requested.
				globIgnores: ['**/IBMPlex*', '**/Shantell_Sans*'],
				maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
			},
		}),
	],
})
