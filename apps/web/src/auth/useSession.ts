import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/** `undefined` while the stored session (or an OAuth redirect) is still being read. */
export function useSession() {
	const [session, setSession] = useState<Session | null | undefined>(undefined)

	useEffect(() => {
		let active = true
		supabase.auth.getSession().then(({ data }) => {
			if (active) setSession(data.session)
		})
		const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
		return () => {
			active = false
			data.subscription.unsubscribe()
		}
	}, [])

	return session
}
