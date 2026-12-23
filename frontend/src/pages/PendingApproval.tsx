import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
  Activity,
  Check,
  Clock,
  Copy,
  Headphones,
  Lock,
  LogOut,
  RefreshCw,
  ShieldX,
  X,
} from 'lucide-react'
import { api } from '../api'
import { Mark } from '../components/music'
import { usePlayer } from '../player'
import { musicAccess } from '../premium'
import { useSession } from '../session'
import type { Settings, User } from '../types'

function formatRequestedDate(timestamp?: number | null): string {
  if (!timestamp || !Number.isFinite(timestamp)) return 'Today'
  const date = new Date(timestamp * 1000)
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return `Today, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  }
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function PendingApprovalPage() {
  const user = useSession((state) => state.user)
  const setUser = useSession((state) => state.setUser)
  const logout = useSession((state) => state.logout)
  const [checking, setChecking] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [supportOpen, setSupportOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    usePlayer.getState().stopForAccess()
  }, [])

  const refreshStatus = useCallback(
    async (manual = false) => {
      if (checking) return
      setChecking(true)
      if (manual) setStatusMessage('')
      try {
        const data = await api<{ user: User; settings: Settings }>('/api/me', {
          cache: 'no-store',
        })
        setUser(data.user, data.settings)
        if (manual && !musicAccess(data.user)) {
          setStatusMessage(
            data.user.accountStatus === 'rejected'
              ? 'Your registration request has not been approved.'
              : 'Still awaiting administrator approval. Please check back shortly.',
          )
        }
      } catch (error) {
        if (manual) {
          setStatusMessage(
            error instanceof Error ? error.message : 'Unable to reach the server right now.',
          )
        }
      } finally {
        setChecking(false)
      }
    },
    [checking, setUser],
  )

  useEffect(() => {
    const check = () => {
      if (!document.hidden && navigator.onLine) {
        void refreshStatus(false)
      }
    }
    const timer = window.setInterval(check, 20000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [refreshStatus])

  if (!user) return <Navigate to="/login" replace />
  if (musicAccess(user)) return <Navigate to="/" replace />

  const rejected = user.accountStatus === 'rejected'
  const copyDetails = () => {
    const text = user.email
      ? `Reso approval request — @${user.username} (${user.email})`
      : `Reso approval request — @${user.username}`
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2500)
      })
    }
  }

  return (
    <div className="approval-page">
      <div className="approval-glow" aria-hidden="true" />
      <header className="approval-topbar">
        <div className="approval-brand">
          <Mark className="h-7 w-7 shrink-0" />
          <span className="approval-brand-name">Reso</span>
          <span className={`approval-role-pill ${rejected ? 'is-rejected' : ''}`}>
            {rejected ? 'ACCESS DECLINED' : 'NEW USER'}
          </span>
        </div>
        <div className="approval-topbar-actions">
          <button
            type="button"
            className="approval-nav-btn"
            onClick={() => setSupportOpen((open) => !open)}
          >
            <Headphones size={16} aria-hidden="true" />
            <span>Contact Support</span>
          </button>
          <button
            type="button"
            className="approval-nav-btn"
            onClick={() => void logout()}
          >
            <LogOut size={16} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="approval-main">
        <section className="approval-card" aria-labelledby="approval-heading">
          <div className="approval-card-kicker">
            <span>{rejected ? 'Registration Review Complete' : 'Awaiting Admin Approval'}</span>
            <span className={`approval-pill ${rejected ? 'is-rejected' : ''}`}>
              {rejected ? 'Not Approved' : 'Pending Permission'}
            </span>
          </div>

          <h1 id="approval-heading" className="approval-title">
            {rejected ? 'Access Not Approved' : 'Welcome to Reso!'}
          </h1>
          <p className="approval-lead">
            {rejected
              ? 'Your registration request was declined by the server administrator. Contact the administrator if you believe this was a mistake.'
              : 'Your registration has been submitted and requires admin permission to access the platform.'}
          </p>

          <div className={`approval-callout ${rejected ? 'is-rejected' : ''}`} role="status">
            <div className="approval-lock-badge" aria-hidden="true">
              {rejected ? <ShieldX size={22} /> : <Lock size={22} />}
            </div>
            <div className="min-w-0">
              <p className="approval-callout-title">
                Status:{' '}
                <strong>
                  {rejected ? 'Declined by Administrator' : 'Pending Administrator Review'}
                </strong>
              </p>
              <p className="approval-callout-body">
                {rejected
                  ? 'Music streaming, search, and library access remain locked until an administrator approves your account.'
                  : 'All new accounts on Reso require admin verification before accessing the music library and platform features.'}
              </p>
            </div>
          </div>

          <ol className="approval-timeline" aria-label="Account verification progress">
            <li className="approval-step is-done">
              <span className="approval-step-dot" aria-hidden="true">
                <Check size={13} strokeWidth={2.7} />
              </span>
              <div>
                <strong>Account Created</strong>
                <p>Your details have been registered.</p>
              </div>
            </li>

            <li className={`approval-step ${rejected ? 'is-rejected' : 'is-active'}`}>
              <span className="approval-step-dot" aria-hidden="true">
                {rejected ? <X size={13} strokeWidth={2.7} /> : <Activity size={13} strokeWidth={2.4} />}
              </span>
              <div>
                <strong>{rejected ? 'Approval Declined' : 'Pending Admin Approval'}</strong>
                <p>
                  {rejected
                    ? 'The administrator did not grant access for this registration.'
                    : 'An administrator is reviewing your registration request.'}
                </p>
              </div>
            </li>

            <li className="approval-step is-upcoming">
              <span className="approval-step-dot" aria-hidden="true">
                <Clock size={13} strokeWidth={2.2} />
              </span>
              <div>
                <strong>Access Granted</strong>
                <p>Once approved, refresh your status to start listening right away.</p>
              </div>
            </li>
          </ol>

          <div className="approval-details">
            {user.email ? (
              <p>
                <span>Registered Email:</span> <strong>{user.email}</strong>
              </p>
            ) : null}
            <p>
              <span>Username:</span> <strong>@{user.username}</strong>
            </p>
            <p>
              <span>Requested on:</span> <strong>{formatRequestedDate(user.createdAt)}</strong>
            </p>
          </div>

          <div className="approval-why">
            <h2>Why is approval required?</h2>
            <p>
              To maintain a secure and high-quality experience for all listeners on Reso, every new
              member is verified by our administrative team. This usually takes less than 24 hours.
            </p>
          </div>

          {statusMessage && (
            <p className="approval-feedback" role="status">
              {statusMessage}
            </p>
          )}

          <div className="approval-actions">
            <button
              type="button"
              className="approval-refresh-btn"
              disabled={checking}
              onClick={() => void refreshStatus(true)}
            >
              <RefreshCw
                size={15}
                className={checking ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              <span>{checking ? 'Checking…' : 'Refresh Status'}</span>
            </button>
            <button
              type="button"
              className="approval-support-link"
              onClick={() => setSupportOpen((open) => !open)}
            >
              Contact Support
            </button>
          </div>

          {supportOpen && (
            <div className="approval-support-box" role="region" aria-label="Contact support">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <strong>Reach your Reso administrator</strong>
                  <p>
                    Share your username <code>@{user.username}</code> with the server owner so they
                    can approve your account in Admin → Users.
                  </p>
                </div>
                <button
                  type="button"
                  className="approval-support-close"
                  aria-label="Close support details"
                  onClick={() => setSupportOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <button type="button" className="approval-copy-btn" onClick={copyDetails}>
                <Copy size={14} aria-hidden="true" />
                <span>{copied ? 'Copied account details' : 'Copy account details'}</span>
              </button>
            </div>
          )}
        </section>

        <footer className="approval-footer">
          <p>
            Need assistance? Reach out to your{' '}
            <button
              type="button"
              className="approval-footer-link"
              onClick={() => setSupportOpen(true)}
            >
              Reso administrator
            </button>
          </p>
          <p>© {new Date().getFullYear()} Reso. All rights reserved.</p>
        </footer>
      </main>
    </div>
  )
}
