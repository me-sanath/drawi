import type { InkInputStats } from '@drawi/ink'
import { atom } from 'tldraw'

const STORAGE_KEY = 'drawi:ink-debug'

function readEnabled() {
	const param = new URLSearchParams(window.location.search).get('inkdebug')
	if (param !== null) localStorage.setItem(STORAGE_KEY, param === '0' ? '0' : '1')
	return localStorage.getItem(STORAGE_KEY) === '1'
}

/** Turn on with `?inkdebug=1`, off with `?inkdebug=0`. Shows pen input stats for the last stroke. */
export const inkDebugEnabled = atom('ink debug enabled', readEnabled())

export const lastInkStats = atom<(InkInputStats & { rebuilt: boolean }) | null>('last ink stats', null)
