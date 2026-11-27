import { useState, type FormEvent } from 'react'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'

export function SignIn() {
	const [email, setEmail] = useState('')
	const [code, setCode] = useState('')
	const [step, setStep] = useState<'email' | 'code'>('email')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	async function run(task: () => Promise<{ error: Error | null }>) {
		setBusy(true)
		setError(null)
		const { error } = await task()
		setBusy(false)
		if (error) setError(error.message)
		return !error
	}

	function signInWithGoogle() {
		void run(() =>
			supabase.auth.signInWithOAuth({
				provider: 'google',
				options: { redirectTo: window.location.origin + window.location.pathname },
			})
		)
	}

	async function sendCode(e: FormEvent) {
		e.preventDefault()
		const sent = await run(() =>
			supabase.auth.signInWithOtp({
				email: email.trim(),
				options: { emailRedirectTo: window.location.origin + window.location.pathname },
			})
		)
		if (sent) setStep('code')
	}

	function verifyCode(e: FormEvent) {
		e.preventDefault()
		void run(() => supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' }))
	}

	return (
		<main className="drawi-screen drawi-signin">
			<div className="drawi-signin-card">
				<h1 className="drawi-wordmark">
					<img src="/logo.svg" alt="drawi" />
				</h1>
				<p className="drawi-muted">Sign in to keep your boards in sync across iPad and web.</p>

				<button className="drawi-button drawi-button-primary" onClick={signInWithGoogle} disabled={busy}>
					Continue with Google
				</button>

				<div className="drawi-divider">or</div>

				{step === 'email' ? (
					<form onSubmit={sendCode} className="drawi-form">
						<input
							className="drawi-input"
							type="email"
							inputMode="email"
							autoComplete="email"
							placeholder="you@example.com"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							required
						/>
						<button className="drawi-button" disabled={busy || !email}>
							Email me a code
						</button>
					</form>
				) : (
					<form onSubmit={verifyCode} className="drawi-form">
						<p className="drawi-muted">
							We emailed {email}. Open the link in this browser, or enter the code if the email has one.
						</p>
						<input
							className="drawi-input drawi-code-input"
							inputMode="numeric"
							autoComplete="one-time-code"
							placeholder="Code"
							value={code}
							onChange={(e) => setCode(e.target.value)}
							autoFocus
							required
						/>
						<button className="drawi-button" disabled={busy || !code}>
							Sign in
						</button>
						<button type="button" className="drawi-link" onClick={() => setStep('email')}>
							Use a different email
						</button>
					</form>
				)}

				{error && <p className="drawi-error">{error}</p>}

				<button className="drawi-link" onClick={() => navigate('/local')}>
					Draw without an account (this device only)
				</button>
			</div>
		</main>
	)
}
