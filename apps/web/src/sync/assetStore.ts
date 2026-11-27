import type { SupabaseClient } from '@supabase/supabase-js'
import type { TLAssetStore } from 'tldraw'

const BUCKET = 'board-assets'
/** Stored in `asset.props.src`; resolved to a short-lived signed URL when rendered. */
const SRC_PREFIX = 'supabase-asset:'
const SIGNED_URL_TTL_S = 60 * 60

export function createSupabaseAssetStore(supabase: SupabaseClient, userId: string, boardId: string): TLAssetStore {
	const signed = new Map<string, { url: string; expiresAt: number }>()

	return {
		async upload(asset, file) {
			const name = file.name.replace(/[^\w.-]+/g, '-').slice(-80) || 'image'
			const path = `${userId}/${boardId}/${asset.id.replace('asset:', '')}-${name}`
			const { error } = await supabase.storage
				.from(BUCKET)
				.upload(path, file, { contentType: file.type, upsert: true })
			if (error) throw error
			return { src: SRC_PREFIX + path }
		},

		async resolve(asset) {
			const src = asset.props.src
			if (!src) return null
			if (!src.startsWith(SRC_PREFIX)) return src
			const path = src.slice(SRC_PREFIX.length)
			const cached = signed.get(path)
			if (cached && cached.expiresAt > Date.now() + 60_000) return cached.url
			const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL_S)
			if (error || !data) return null
			signed.set(path, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_TTL_S * 1000 })
			return data.signedUrl
		},
	}
}
