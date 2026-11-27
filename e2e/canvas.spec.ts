import { expect, test, type Page } from '@playwright/test'

type EditorHandle = {
	getCurrentToolId(): string
	getPath(): string
	getCurrentPageShapes(): { id: string; type: string; x: number; y: number; props: Record<string, unknown> }[]
	getBindingsFromShape(id: string, type: string): unknown[]
	selectAll(): void
	getSelectedShapeIds(): string[]
	getSelectionScreenBounds(): { x: number; y: number; w: number; h: number } | undefined
	setCurrentTool(id: string): void
}

declare global {
	interface Window {
		editor: EditorHandle
	}
}

async function openCanvas(page: Page) {
	await page.goto('/local')
	await page.locator('.tl-canvas').waitFor()
	await page.waitForFunction(() => !!window.editor)
}

function shapesOfType(page: Page, type: string) {
	return page.evaluate((t) => window.editor.getCurrentPageShapes().filter((s) => s.type === t), type)
}

async function scribble(page: Page, x: number, y: number, width: number) {
	await page.mouse.move(x, y)
	await page.mouse.down()
	for (let i = 1; i <= 40; i++) {
		await page.mouse.move(x + (width * i) / 40, y + Math.sin(i / 3) * 25)
	}
	await page.mouse.up()
}

test('pen draws a smoothed ink stroke and the live layer clears', async ({ page }) => {
	await openCanvas(page)
	await page.keyboard.press('d')
	expect(await page.evaluate(() => window.editor.getCurrentToolId())).toBe('ink')

	await scribble(page, 300, 300, 400)

	const inks = await shapesOfType(page, 'ink')
	expect(inks).toHaveLength(1)
	expect(String(inks[0]!.props.points).length).toBeGreaterThan(40)

	// The overlay is cleared two frames after commit, leaving only the committed shape.
	await page.waitForTimeout(100)
	const overlayHasInk = await page.evaluate(() => {
		const canvas = document.querySelector<HTMLCanvasElement>('.drawi-live-ink')!
		const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
		for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true
		return false
	})
	expect(overlayHasInk).toBe(false)
	await expect(page.locator('.tl-shape[data-shape-type="ink"] path')).toHaveCount(1)
	await page.screenshot({ path: 'test-results/ink.png' })
})

test('Apple Pencil-style pen events with pressure create a pen stroke', async ({ page }) => {
	await openCanvas(page)
	await page.keyboard.press('d')

	await page.evaluate(() => {
		// Synthetic pointers have no active pointer to capture.
		Element.prototype.setPointerCapture = () => {}
		Element.prototype.releasePointerCapture = () => {}
		const canvas = document.querySelector('.tl-canvas')!
		const base = { pointerId: 7, pointerType: 'pen', bubbles: true, cancelable: true, isPrimary: true }
		canvas.dispatchEvent(
			new PointerEvent('pointerdown', { ...base, clientX: 300, clientY: 500, pressure: 0.2, buttons: 1 })
		)
		for (let i = 1; i <= 30; i++) {
			document.body.dispatchEvent(
				new PointerEvent('pointermove', {
					...base,
					clientX: 300 + i * 8,
					clientY: 500 + Math.cos(i / 4) * 20,
					pressure: 0.2 + (i / 30) * 0.7,
					buttons: 1,
				})
			)
		}
		canvas.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: 540, clientY: 500, pressure: 0 }))
	})

	const inks = await shapesOfType(page, 'ink')
	expect(inks).toHaveLength(1)
	expect(inks[0]!.props.isPen).toBe(true)
})

test('eraser removes ink strokes', async ({ page }) => {
	await openCanvas(page)
	await page.keyboard.press('d')
	await scribble(page, 300, 300, 300)
	expect(await shapesOfType(page, 'ink')).toHaveLength(1)

	await page.keyboard.press('e')
	await page.mouse.move(450, 200)
	await page.mouse.down()
	await page.mouse.move(450, 300, { steps: 10 })
	await page.mouse.move(450, 400, { steps: 10 })
	await page.mouse.up()
	expect(await shapesOfType(page, 'ink')).toHaveLength(0)
})

test('quick connect binds an arrow between two cards', async ({ page }) => {
	await openCanvas(page)
	for (const [x, y] of [
		[250, 250],
		[650, 450],
	] as const) {
		await page.keyboard.press('r')
		await page.mouse.move(x, y)
		await page.mouse.down()
		await page.mouse.move(x + 160, y + 90, { steps: 5 })
		await page.mouse.up()
	}
	expect(await shapesOfType(page, 'geo')).toHaveLength(2)

	await page.keyboard.press('Escape')
	await page.evaluate(() => {
		window.editor.selectAll()
	})
	await page.keyboard.press('c')

	const arrows = await shapesOfType(page, 'arrow')
	expect(arrows).toHaveLength(1)
	expect(arrows[0]!.props.kind).toBe('elbow')
	const bindings = await page.evaluate((id) => window.editor.getBindingsFromShape(id, 'arrow'), arrows[0]!.id)
	expect(bindings).toHaveLength(2)

	await page.screenshot({ path: 'test-results/quick-connect.png' })
})

test('lasso selects only the strokes it encloses and drags them', async ({ page }) => {
	await openCanvas(page)
	await page.keyboard.press('d')
	await scribble(page, 250, 250, 150)
	await scribble(page, 650, 520, 150)
	const [inside, outside] = await shapesOfType(page, 'ink')

	await expect(page.getByTestId('tools.lasso')).toBeVisible()
	await page.keyboard.press('l')
	expect(await page.evaluate(() => window.editor.getCurrentToolId())).toBe('lasso')

	const lassoAround = async (left: number, top: number, right: number, bottom: number) => {
		await page.mouse.move(left, top)
		await page.mouse.down()
		for (const [x, y] of [
			[right, top],
			[right, bottom],
			[left, bottom],
			[left, top + 5],
		] as const) {
			await page.mouse.move(x, y, { steps: 8 })
		}
		await page.mouse.up()
	}
	const toolState = () =>
		page.evaluate(() => ({
			tool: window.editor.getCurrentToolId(),
			path: window.editor.getPath(),
			selected: window.editor.getSelectedShapeIds(),
		}))

	await lassoAround(220, 190, 440, 310)
	// The selection is shown by the select tool, so its handles appear, while the toolbar stays on lasso.
	expect(await toolState()).toEqual({ tool: 'lasso', path: 'select.idle', selected: [inside!.id] })
	await page.screenshot({ path: 'test-results/lasso-selected.png' })

	await page.mouse.move(325, 250)
	await page.mouse.down()
	await page.mouse.move(425, 350, { steps: 10 })
	await page.mouse.up()
	const moved = (await shapesOfType(page, 'ink')).find((s) => s.id === inside!.id)!
	expect(moved.x - inside!.x).toBeCloseTo(100, 0)
	expect((await shapesOfType(page, 'ink')).find((s) => s.id === outside!.id)!.x).toBe(outside!.x)
	expect(await toolState()).toMatchObject({ tool: 'lasso', selected: [inside!.id] })

	// Pressing outside the selection starts a new loop rather than a box selection.
	await lassoAround(620, 460, 840, 580)
	expect(await toolState()).toMatchObject({ tool: 'lasso', selected: [outside!.id] })

	await page.mouse.click(900, 150)
	expect(await toolState()).toMatchObject({ tool: 'lasso', selected: [] })

	await page.keyboard.press('v')
	expect(await toolState()).toMatchObject({ tool: 'select', path: 'select.idle' })
})

test('a selection offers quick duplicate and delete beside it', async ({ page }) => {
	await openCanvas(page)
	await page.keyboard.press('d')
	await scribble(page, 250, 250, 150)
	const actions = page.locator('.drawi-selection-actions')
	await expect(actions).toHaveCount(0)

	// Lasso selection.
	await page.keyboard.press('l')
	await page.mouse.move(220, 190)
	await page.mouse.down()
	for (const [x, y] of [
		[440, 190],
		[440, 310],
		[220, 310],
		[220, 195],
	] as const) {
		await page.mouse.move(x, y, { steps: 8 })
	}
	await page.mouse.up()
	await expect(actions).toBeVisible()
	const selection = (await page.evaluate(() => window.editor.getSelectionScreenBounds()))!
	const box = (await actions.boundingBox())!
	expect(box.x).toBeGreaterThan(selection.x + selection.w)
	await page.screenshot({ path: 'test-results/selection-actions.png' })

	await page.getByTestId('selection-actions.duplicate').click()
	await expect.poll(async () => (await shapesOfType(page, 'ink')).length).toBe(2)
	expect(await page.evaluate(() => window.editor.getCurrentToolId())).toBe('lasso')
	await expect(actions).toBeVisible()

	// Hidden while the selection is dragged.
	const copy = (await page.evaluate(() => window.editor.getSelectionScreenBounds()))!
	await page.mouse.move(copy.x + copy.w / 2, copy.y + copy.h / 2)
	await page.mouse.down()
	await page.mouse.move(copy.x + copy.w / 2 + 40, copy.y + copy.h / 2 + 200, { steps: 6 })
	await expect(actions).toHaveCount(0)
	await page.mouse.up()
	await expect(actions).toBeVisible()

	await page.getByTestId('selection-actions.delete').click()
	await expect.poll(async () => (await shapesOfType(page, 'ink')).length).toBe(1)
	await expect(actions).toHaveCount(0)

	// Select tool selection.
	await page.keyboard.press('v')
	await page.evaluate(() => void window.editor.selectAll())
	await expect(actions).toBeVisible()
	await page.getByTestId('selection-actions.delete').click()
	expect(await shapesOfType(page, 'ink')).toHaveLength(0)
})

test('highlighter draws, and the toolbar drags by its grip and docks again', async ({ page }) => {
	await openCanvas(page)
	await page.evaluate(() => localStorage.removeItem('drawi:toolbar-offset'))
	await page.reload()
	await page.waitForFunction(() => !!window.editor)

	await page.getByTestId('tools.highlight').click()
	await scribble(page, 300, 300, 300)
	expect(await shapesOfType(page, 'highlight')).toHaveLength(1)

	const tools = page.locator('.tlui-main-toolbar__inner')
	const grip = page.getByTestId('toolbar.grip')

	// The grip stays beside the tools whatever tool is active, including those that add the lock row above.
	// Ends on select so the toolbar has settled before it is dragged.
	for (const tool of ['select', 'lasso', 'hand', 'ink', 'highlight', 'eraser', 'text', 'geo', 'arrow', 'select']) {
		await page.evaluate((t) => void window.editor.setCurrentTool(t), tool)
		await expect
			.poll(async () => {
				const g = (await grip.boundingBox())!
				const pill = (await page.locator('.tlui-main-toolbar__tools').boundingBox())!
				return { tool, top: Math.round(g.y - pill.y), gap: Math.round(pill.x - (g.x + g.width)) }
			})
			.toEqual({ tool, top: 0, gap: 6 })
	}
	const home = (await tools.boundingBox())!
	const dragGrip = async (dx: number, dy: number) => {
		const g = (await grip.boundingBox())!
		await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
		await page.mouse.down()
		await page.mouse.move(g.x + g.width / 2 + dx, g.y + g.height / 2 + dy, { steps: 8 })
		await page.mouse.up()
	}

	await dragGrip(-150, -300)
	let box = (await tools.boundingBox())!
	expect(box.x - home.x).toBeCloseTo(-150, 0)
	expect(box.y - home.y).toBeCloseTo(-300, 0)
	await expect(page.locator('.tlui-main-toolbar__tools [data-testid^="tools."]:visible')).toHaveCount(10)

	// The spot survives a reload.
	await page.reload()
	await page.waitForFunction(() => !!window.editor)
	box = (await tools.boundingBox())!
	expect(box.y - home.y).toBeCloseTo(-300, 0)

	// Double tapping the grip docks it back at the bottom.
	const g = (await grip.boundingBox())!
	await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2)
	await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2)
	await expect.poll(async () => (await tools.boundingBox())!.y).toBeCloseTo(home.y, 0)

	// Letting go near the bottom spot snaps onto it.
	await dragGrip(20, -15)
	await expect.poll(async () => (await tools.boundingBox())!.x).toBeCloseTo(home.x, 0)
	await page.screenshot({ path: 'test-results/toolbar.png' })
})

test('iPad always offers full screen and explains when it is refused', async ({ page }, testInfo) => {
	test.skip(testInfo.project.name !== 'webkit-ipad', 'iPad only')
	await openCanvas(page)
	await page.getByTestId('main-menu.button').click()
	const item = page.getByText('Full screen', { exact: true })
	await expect(item).toBeVisible()
	if (await page.evaluate(() => document.fullscreenEnabled)) return
	await item.click()
	await expect(page.getByText('Full screen isn’t available here')).toBeVisible({ timeout: 3000 })
})

test('desktop keeps the colour grid instead of the dial', async ({ page }, testInfo) => {
	test.skip(testInfo.project.name === 'webkit-ipad', 'the dial replaces the grid on iPad')
	await openCanvas(page)
	await page.keyboard.press('d')
	await expect(page.locator('[data-testid="style.color.red"]')).toBeVisible()
	await expect(page.locator('.drawi-dial')).toHaveCount(0)
})

test('colour dial picks into the middle, rotates, recolours the selection and slides along the edge', async ({
	page,
}, testInfo) => {
	test.skip(testInfo.project.name !== 'webkit-ipad', 'the colour dial is iPad only')
	await page.addInitScript(() => {
		const start = AudioBufferSourceNode.prototype.start
		;(window as unknown as { sounds: number }).sounds = 0
		AudioBufferSourceNode.prototype.start = function (...args) {
			;(window as unknown as { sounds: number }).sounds++
			return start.apply(this, args)
		}
	})
	const sounds = () => page.evaluate(() => (window as unknown as { sounds: number }).sounds)
	await openCanvas(page)
	await page.evaluate(() => {
		localStorage.removeItem('drawi:color-dial-y')
		localStorage.removeItem('drawi:dial-sounds')
	})
	await page.reload()
	await page.waitForFunction(() => !!window.editor)
	await page.keyboard.press('d')
	await expect(page.locator('[data-testid="style.color.red"]')).toHaveCount(0)

	const ring = (await page.locator('.drawi-dial__ring').boundingBox())!
	const center = { x: ring.x + ring.width, y: ring.y + ring.height / 2 }
	const at = (deg: number, r = 63): [number, number] => [
		center.x + r * Math.cos((deg * Math.PI) / 180),
		center.y + r * Math.sin((deg * Math.PI) / 180),
	]
	const checked = () => page.locator('.drawi-dial__segment[aria-checked="true"]').getAttribute('aria-label')
	const inMiddle = () =>
		page.evaluate(([x, y]) => {
			let best = { label: '', distance: Infinity }
			for (const el of document.querySelectorAll('.drawi-dial__segment')) {
				const r = el.getBoundingClientRect()
				const distance = Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y)
				if (distance < best.distance) best = { label: el.getAttribute('aria-label')!, distance }
			}
			return best.label
		}, at(180))

	await expect.poll(inMiddle).toBe('Black')
	expect(await checked()).toBe('Black')

	// A tapped colour turns to the middle of the semicircle.
	await page.mouse.click(...at(130))
	expect(await sounds()).toBe(1)
	const first = await checked()
	expect(first).not.toBe('Black')
	await expect.poll(inMiddle).toBe(first)
	expect(await shapesOfType(page, 'ink')).toHaveLength(0)

	// Segment boundaries (here 195°) must not fall through to the canvas.
	await page.mouse.click(...at(195))
	expect(await shapesOfType(page, 'ink')).toHaveLength(0)
	await expect.poll(inMiddle).toBe(await checked())

	await scribble(page, 300, 300, 300)
	const [stroke] = await shapesOfType(page, 'ink')
	expect(stroke!.props.color).not.toBe('black')

	// Dragging along the arc browses by whole segments without picking, ticking past each colour.
	const beforeDrag = await checked()
	const soundsBeforeDrag = await sounds()
	const dragArc = async () => {
		await page.mouse.move(...at(220))
		await page.mouse.down()
		for (let a = 220; a >= 160; a -= 5) {
			await page.mouse.move(...at(a))
			await page.waitForTimeout(10)
		}
		await page.mouse.up()
	}
	await dragArc()
	await expect.poll(inMiddle).not.toBe(beforeDrag)
	expect(await checked()).toBe(beforeDrag)
	expect(await shapesOfType(page, 'ink')).toHaveLength(1)
	expect((await sounds()) - soundsBeforeDrag).toBeGreaterThanOrEqual(2)

	// The menu switch silences the dial.
	await page.getByTestId('main-menu.button').click()
	await page.getByText('Colour dial sounds', { exact: true }).click()
	await page.keyboard.press('Escape')
	const soundsWhenMuted = await sounds()
	await dragArc()
	expect(await sounds()).toBe(soundsWhenMuted)

	// With a shape selected, picking recolours it.
	await page.keyboard.press('v')
	await page.evaluate(() => window.editor.selectAll())
	await page.mouse.click(...at(150))
	const [recoloured] = await shapesOfType(page, 'ink')
	expect(recoloured!.props.color).not.toBe(stroke!.props.color)
	await expect.poll(inMiddle).toBe(await checked())

	const grip = (await page.locator('.drawi-dial__grip').boundingBox())!
	await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
	await page.mouse.down()
	await page.mouse.move(grip.x + grip.width / 2, grip.y - 200, { steps: 8 })
	await page.mouse.up()
	const moved = (await page.locator('.drawi-dial__ring').boundingBox())!
	expect(moved.y).toBeCloseTo(ring.y - 200 - grip.height / 2, -1)
	expect(moved.x).toBeCloseTo(ring.x, 0)
	await page.screenshot({ path: 'test-results/color-dial.png' })
})

test('text offers exactly the three drawi fonts', async ({ page }) => {
	await openCanvas(page)
	await page.keyboard.press('t')
	const fontButtons = page.locator('[data-testid^="style.font."]')
	await expect(fontButtons).toHaveCount(3)
	await page.keyboard.press('Escape')

	await page.evaluate(() => {
		;(['draw', 'sans', 'mono'] as const).forEach((font, i) =>
			window.editor.createShape({
				type: 'text',
				x: 200,
				y: 160 + i * 110,
				props: {
					font,
					size: 'xl',
					richText: {
						type: 'doc',
						content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Loopy e\u2019s & bubble letters 123' }] }],
					},
				},
			})
		)
	})
	for (const family of ['Patrick Hand', 'Plus Jakarta Sans', 'JetBrains Mono']) {
		await expect.poll(() => page.evaluate((f) => document.fonts.check(`32px '${f}'`), family)).toBe(true)
	}
	await page.screenshot({ path: 'test-results/fonts.png' })
})
