import { FormEvent, useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Mark } from '../components/music'
import { useSession } from '../session'
import type { Settings, User } from '../types'

type AuthConfig = {
  registrationEnabled: boolean
  invitationRequired: boolean
  firstUser: boolean
}

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  registrationEnabled: true,
  invitationRequired: false,
  firstUser: false,
}

function useAuthConfig(): AuthConfig {
  const [config, setConfig] = useState<AuthConfig>(DEFAULT_AUTH_CONFIG)
  useEffect(() => {
    let active = true
    void api<AuthConfig>('/api/auth/config', { cache: 'no-store' })
      .then((data) => {
        if (active && data) setConfig(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  return config
}

export function Welcome() {
  const user = useSession((state) => state.user)
  const config = useAuthConfig()
  if (user) return <Navigate to="/" replace />
  return (
    <main className="grid h-full overflow-auto place-items-center px-5 py-10">
      <div className="w-full max-w-md text-center">
        <Mark className="mx-auto h-16 w-16" />
        <p className="mt-6 text-sm uppercase tracking-[0.22em] text-gold">Self-hosted music</p>
        <h1 className="mt-3 text-5xl font-semibold tracking-tight">Muify</h1>
        <p className="mt-4 text-mist">Search, keep, and play your music on this server. Desktop and Android use the same library.</p>
        <Link to="/login" className="mt-8 flex h-12 items-center justify-center rounded-full bg-accent font-semibold text-black">Sign in</Link>
        {config.registrationEnabled && (
          <Link to="/signup" className="mt-3 flex h-12 items-center justify-center rounded-full border border-white/10 font-medium">Create account</Link>
        )}
      </div>
    </main>
  )
}

export function Auth({ mode }: { mode: 'login' | 'signup' }) {
  const navigate = useNavigate()
  const setUser = useSession((state) => state.setUser)
  const user = useSession((state) => state.user)
  const config = useAuthConfig()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [invitation, setInvitation] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (user) return <Navigate to="/" replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const path = mode === 'login' ? '/api/login' : '/api/signup'
      const body = mode === 'login'
        ? { username, password, otp }
        : {
            username,
            password,
            displayName,
            email,
            ...(config.invitationRequired ? { invitation: invitation.trim() } : {}),
          }
      const data = await api<{ user: User; settings?: Settings }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      const me = data.settings ? data : await api<{ user: User; settings: Settings }>('/api/me')
      setUser(me.user, me.settings)
      navigate('/')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'signup' && !config.registrationEnabled) {
    return (
      <main className="grid h-full overflow-auto place-items-center px-5 py-10">
        <div className="w-full max-w-md rounded-[2rem] bg-side p-6 text-center shadow-lift sm:p-8">
          <Mark className="mx-auto h-12 w-12" />
          <h1 className="mt-4 text-3xl font-semibold">Sign-up disabled</h1>
          <p className="mt-2 text-sm text-mist">New account registration is currently disabled by the administrator.</p>
          <Link to="/login" className="mt-6 flex h-12 items-center justify-center rounded-full bg-accent font-semibold text-black">Sign in</Link>
        </div>
      </main>
    )
  }

  return (
    <main className="grid h-full overflow-auto place-items-center px-5 py-10">
      <form onSubmit={(event) => void submit(event)} className="w-full max-w-md rounded-[2rem] bg-side p-6 shadow-lift sm:p-8">
        <Mark className="mx-auto h-12 w-12" />
        <h1 className="mt-4 text-center text-3xl font-semibold">{mode === 'login' ? 'Welcome back' : 'Create account'}</h1>
        <p className="mt-2 text-center text-sm text-mist">
          {mode === 'login'
            ? 'Sign in to your music on this server.'
            : config.firstUser
              ? 'The first account created on this server becomes the administrator.'
              : 'A private shelf on this Muify server.'}
        </p>
        <div className="mt-6 space-y-3">
          {mode === 'signup' && (
            <Field label="Name" value={displayName} onChange={setDisplayName} autoComplete="name" />
          )}
          {mode === 'signup' && <label className="block text-sm text-mist">Email (optional)<input value={email} onChange={e => setEmail(e.target.value)} type="email" maxLength={254} autoComplete="email" className="mt-1 h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-paper outline-none focus:border-accent" /></label>}
          <Field label="Username" value={username} onChange={setUsername} autoComplete="username" />
          {mode === 'login' && <label className="block text-sm text-mist">Authenticator code (if enabled)<input value={otp} onChange={e => setOtp(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="mt-1 h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-paper outline-none focus:border-accent" /></label>}
          {mode === 'signup' && config.invitationRequired && (
            <Field label="Invitation code" value={invitation} onChange={setInvitation} autoComplete="off" />
          )}
          <Field label="Password" value={password} onChange={setPassword} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </div>
        {error && <p className="mt-3 text-sm text-gold" role="alert">{error}</p>}
        <button type="submit" disabled={busy} className="mt-5 h-12 w-full rounded-full bg-accent font-semibold text-black disabled:opacity-60">
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
        {(mode === 'signup' || config.registrationEnabled) && (
          <p className="mt-4 text-center text-sm text-mist">
            {mode === 'login' ? 'New here?' : 'Already have an account?'}{' '}
            <Link to={mode === 'login' ? '/signup' : '/login'} className="text-gold">{mode === 'login' ? 'Create account' : 'Sign in'}</Link>
          </p>
        )}
      </form>
    </main>
  )
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: string
  autoComplete?: string
}) {
  return (
    <label className="block text-sm text-mist">
      {label}
      <input
        value={value}
        type={type}
        autoComplete={autoComplete}
        required
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-paper outline-none focus:border-accent"
      />
    </label>
  )
}
