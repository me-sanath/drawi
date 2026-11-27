import mono400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url'
import mono700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url'
import hand400 from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url'
import jakarta400 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2?url'
import jakarta700 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-700-normal.woff2?url'
import { DEFAULT_THEME, type TLTheme, type TLThemeFont, type TLThemes } from 'tldraw'

/** Without a bold file the browser synthesises bold from the regular one. */
function font(family: string, fallback: string, regular: string, bold?: string): TLThemeFont {
	return {
		fontFamily: `'${family}', ${fallback}`,
		icon: <span style={{ fontFamily: `'${family}', ${fallback}`, fontSize: 16, lineHeight: 1 }}>Aa</span>,
		faces: [
			{ family, src: { url: regular, format: 'woff2' }, weight: 'normal', style: 'normal' },
			...(bold ? [{ family, src: { url: bold, format: 'woff2' }, weight: 'bold', style: 'normal' }] : []),
		],
	}
}

/**
 * drawi offers exactly three fonts. They reuse tldraw's built-in font slots
 * because the font style validator only accepts draw/sans/serif/mono:
 * draw = Fancy, sans = Corporate, mono = Technical. Serif is removed.
 */
const { serif: _serif, ...builtInFonts } = DEFAULT_THEME.fonts
const fonts = {
	...builtInFonts,
	draw: font('Patrick Hand', 'cursive', hand400),
	sans: font('Plus Jakarta Sans', 'sans-serif', jakarta400, jakarta700),
	mono: font('JetBrains Mono', 'monospace', mono400, mono700),
} as TLTheme['fonts']

export const themes: Partial<TLThemes> = {
	default: { ...DEFAULT_THEME, fonts },
}

export const fontTranslations = {
	'font-style.draw': 'Fancy',
	'font-style.sans': 'Corporate',
	'font-style.mono': 'Technical',
}
