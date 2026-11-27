import { expect, test } from '@playwright/test'

test('signed-out users see sign-in and can draw without an account', async ({ page }) => {
	await page.goto('/')
	await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
	await expect(page.getByRole('button', { name: 'Email me a code' })).toBeDisabled()

	await page.getByPlaceholder('you@example.com').fill('someone@example.com')
	await expect(page.getByRole('button', { name: 'Email me a code' })).toBeEnabled()

	await page.getByRole('button', { name: /Draw without an account/ }).click()
	await expect(page).toHaveURL(/\/local$/)
	await page.locator('.tl-canvas').waitFor()
	await expect(page.getByText('This device only')).toBeVisible()
})
