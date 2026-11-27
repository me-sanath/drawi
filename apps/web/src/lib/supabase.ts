import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
	import.meta.env.VITE_SUPABASE_URL,
	import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
	{
		auth: {
			// PKCE + full-page redirect keeps the OAuth round trip inside an installed
			// iPad web app; popups open real Safari, whose storage the app can't see.
			flowType: 'pkce',
			detectSessionInUrl: true,
			persistSession: true,
			autoRefreshToken: true,
		},
	}
)
