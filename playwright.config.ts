import { defineConfig, devices } from '@playwright/test'

// Same server as `npm run dev:ipad`, so tests reuse it when it is already running
// (Vite allows only one dev server per project).
const baseURL = 'https://localhost:5173'

export default defineConfig({
	testDir: './e2e',
	outputDir: './test-results',
	fullyParallel: true,
	use: {
		baseURL,
		ignoreHTTPSErrors: true,
	},
	projects: [
		{
			name: 'webkit-ipad',
			use: { ...devices['iPad Pro 11 landscape'] },
		},
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] },
		},
	],
	webServer: {
		command: 'npm run dev:ipad -- --port 5173 --strictPort',
		url: baseURL,
		ignoreHTTPSErrors: true,
		reuseExistingServer: true,
		timeout: 60_000,
	},
})
