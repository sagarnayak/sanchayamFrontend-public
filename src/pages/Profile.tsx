import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import api from '../lib/api'
import ConfirmDialog from '../components/ConfirmDialog'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const SESSION_KEY = 'sch_sessions'
const SESSION_TTL = 2 * 60 * 1000

const CURRENCIES = [
  { code: 'INR', label: 'INR - Indian Rupee' },
  { code: 'USD', label: 'USD - US Dollar' },
  { code: 'EUR', label: 'EUR - Euro' },
  { code: 'GBP', label: 'GBP - British Pound' },
  { code: 'AED', label: 'AED - UAE Dirham' },
  { code: 'SGD', label: 'SGD - Singapore Dollar' },
  { code: 'CAD', label: 'CAD - Canadian Dollar' },
  { code: 'AUD', label: 'AUD - Australian Dollar' },
  { code: 'HKD', label: 'HKD - Hong Kong Dollar' },
  { code: 'JPY', label: 'JPY - Japanese Yen' },
  { code: 'CHF', label: 'CHF - Swiss Franc' },
  { code: 'SAR', label: 'SAR - Saudi Riyal' },
]

interface Session {
  id: string
  created_at: string
  last_seen_at: string
  expires_at: string
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

export default function Profile() {
  const { user, refreshUser } = useAuth()

  // account section
  const [name, setName] = useState(user?.name ?? '')
  const [currency, setCurrency] = useState(user?.base_currency ?? 'INR')
  const [accountSaving, setAccountSaving] = useState(false)
  const [accountMsg, setAccountMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // password section
  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [pwSaving, setPwSaving] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // sessions section
  const [sessions, setSessions] = useState<Session[]>(() =>
    readTTL<Session[]>(SESSION_KEY, SESSION_TTL) ?? []
  )
  const [sessionsLoading, setSessionsLoading] = useState(() =>
    readTTL<Session[]>(SESSION_KEY, SESSION_TTL) === null
  )
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null)

  useEffect(() => {
    api.get('/profile/sessions')
      .then(res => {
        setSessions(res.data)
        writeTTL(SESSION_KEY, res.data)
      })
      .catch(() => {})
      .finally(() => setSessionsLoading(false))
  }, [])

  const saveAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    setAccountSaving(true)
    setAccountMsg(null)
    try {
      await api.patch('/profile', { name, base_currency: currency })
      await refreshUser()
      setAccountMsg({ type: 'success', text: 'Account updated.' })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setAccountMsg({ type: 'error', text: msg ?? 'Failed to update account.' })
    } finally {
      setAccountSaving(false)
    }
  }

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPwMsg(null)
    if (newPw.length < 8) { setPwMsg({ type: 'error', text: 'New password must be at least 8 characters.' }); return }
    if (newPw !== confirmPw) { setPwMsg({ type: 'error', text: 'Passwords do not match.' }); return }
    setPwSaving(true)
    try {
      await api.patch('/profile/password', { current_password: currentPw, new_password: newPw })
      setCurrentPw(''); setNewPw(''); setConfirmPw('')
      setPwMsg({ type: 'success', text: 'Password changed. Other sessions have been signed out.' })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setPwMsg({ type: 'error', text: msg ?? 'Failed to change password.' })
    } finally {
      setPwSaving(false)
    }
  }

  const revokeSession = async (id: string) => {
    try {
      await api.delete(`/profile/sessions/${id}`)
      setSessions(prev => {
        const updated = prev.filter(s => s.id !== id)
        writeTTL(SESSION_KEY, updated)
        return updated
      })
    } catch {}
    setRevokeTarget(null)
  }

  const [codeCopied, setCodeCopied] = useState(false)

  const copyCode = () => {
    const code = user?.profile_code ?? ''
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).then(() => { setCodeCopied(true); setTimeout(() => setCodeCopied(false), 2000) })
    } else {
      const ta = document.createElement('textarea')
      ta.value = code
      ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.focus(); ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      setCodeCopied(true); setTimeout(() => setCodeCopied(false), 2000)
    }
  }

  const strength = newPw.length === 0 ? 0 : newPw.length < 8 ? 1 : newPw.length < 12 ? 2 : 3
  const strengthColors = ['#1E2733', '#E05555', '#C9973A', '#3CB371']
  const strengthLabels = ['', 'Weak', 'Good', 'Strong']

  return (
    <div style={styles.page}>
      <style>{css}</style>
      <div style={styles.inner}>

      <div style={styles.header}>
        <h1 style={styles.title}>Profile</h1>
      </div>

      <div style={styles.codeBox}>
        <div>
          <div style={styles.codeLabel}>Your profile code</div>
          <div style={styles.codeValue}>{user?.profile_code}</div>
        </div>
        <button className="p-code-copy" onClick={copyCode}>
          {codeCopied ? 'Copied!' : 'Copy'}
        </button>
      </div>

      <div className="profile-top-grid">
      {/* account */}
      <section style={styles.card}>
        <h2 style={styles.sectionTitle}>Account</h2>
        <form onSubmit={saveAccount}>
          {accountMsg && (
            <div className={accountMsg.type === 'success' ? 'p-success' : 'p-error'}>
              {accountMsg.text}
            </div>
          )}
          <div style={styles.field}>
            <label style={styles.label}>Name</label>
            <input
              className="p-input"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Email</label>
            <input className="p-input" type="email" value={user?.email ?? ''} disabled style={{ opacity: 0.5, cursor: 'not-allowed' }} />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Base currency</label>
            <select className="p-input" value={currency} onChange={e => setCurrency(e.target.value)} style={{ cursor: 'pointer' }}>
              {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
            <p style={styles.hint}>All portfolio values are displayed in this currency.</p>
          </div>
          <button className="p-btn" type="submit" disabled={accountSaving}>
            {accountSaving ? 'Saving...' : 'Save changes'}
          </button>
        </form>
      </section>

      {/* password */}
      <section style={styles.card}>
        <h2 style={styles.sectionTitle}>Change password</h2>
        <form onSubmit={savePassword}>
          {pwMsg && (
            <div className={pwMsg.type === 'success' ? 'p-success' : 'p-error'}>
              {pwMsg.text}
            </div>
          )}
          <div style={styles.field}>
            <label style={styles.label}>Current password</label>
            <input
              className="p-input"
              type={showPw ? 'text' : 'password'}
              value={currentPw}
              onChange={e => setCurrentPw(e.target.value)}
              required
            />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>New password</label>
            <input
              className="p-input"
              type={showPw ? 'text' : 'password'}
              value={newPw}
              onChange={e => setNewPw(e.target.value)}
              required
            />
            {newPw.length > 0 && (
              <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '4px', flex: 1 }}>
                  {[1, 2, 3].map(i => (
                    <div key={i} style={{
                      flex: 1, height: '3px', borderRadius: '2px',
                      background: i <= strength ? strengthColors[strength] : '#1E2733',
                      transition: 'background 0.2s',
                    }} />
                  ))}
                </div>
                <span style={{ fontSize: '11px', color: strengthColors[strength] }}>{strengthLabels[strength]}</span>
              </div>
            )}
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Confirm new password</label>
            <input
              className="p-input"
              type={showPw ? 'text' : 'password'}
              value={confirmPw}
              onChange={e => setConfirmPw(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <input
              type="checkbox"
              id="show-pw"
              checked={showPw}
              onChange={e => setShowPw(e.target.checked)}
              style={{ cursor: 'pointer', accentColor: '#C9973A' }}
            />
            <label htmlFor="show-pw" style={{ ...styles.label, margin: 0, cursor: 'pointer' }}>Show passwords</label>
          </div>
          <button className="p-btn" type="submit" disabled={pwSaving}>
            {pwSaving ? 'Saving...' : 'Change password'}
          </button>
        </form>
      </section>

      </div>

      {/* sessions */}
      <section style={{ ...styles.card, marginBottom: '20px' }}>
        <h2 style={styles.sectionTitle}>Active sessions</h2>
        {sessionsLoading ? (
          <p style={{ color: '#4A4F5E', fontSize: '14px' }}>Loading...</p>
        ) : sessions.length === 0 ? (
          <p style={{ color: '#4A4F5E', fontSize: '14px' }}>No active sessions.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {sessions.map(s => (
              <div key={s.id} style={styles.sessionRow}>
                <div style={{ flex: 1 }}>
                  <div style={styles.sessionDate}>Last active: {formatDate(s.last_seen_at)}</div>
                  <div style={styles.sessionSub}>Created: {formatDate(s.created_at)}</div>
                </div>
                <button className="p-revoke" onClick={() => setRevokeTarget(s.id)}>Revoke</button>
              </div>
            ))}
          </div>
        )}
      </section>

      </div>

      {revokeTarget && (
        <ConfirmDialog
          message="Revoke this session? That device will be signed out."
          confirmLabel="Revoke"
          onConfirm={() => revokeSession(revokeTarget)}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    padding: '48px 24px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: '1000px',
  },
  header: {
    marginBottom: '16px',
  },
  title: {
    fontSize: '22px',
    fontWeight: 600,
  },
  codeBox: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    background: '#161C26',
    border: '1px solid #1E2733',
    borderRadius: '10px',
    padding: '16px 20px',
    marginBottom: '24px',
  },
  codeLabel: {
    fontSize: '12px',
    color: '#4A4F5E',
    fontWeight: 500,
    marginBottom: '4px',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.05em',
  },
  codeValue: {
    fontSize: '20px',
    fontWeight: 700,
    fontFamily: 'monospace',
    color: '#C9973A',
    letterSpacing: '0.1em',
  },
  card: {
    background: '#161C26',
    border: '1px solid #1E2733',
    borderRadius: '12px',
    padding: '28px',
    marginBottom: '0',
  },
  sectionTitle: {
    fontSize: '15px',
    fontWeight: 600,
    marginBottom: '20px',
    color: '#F4F4F0',
  },
  field: {
    marginBottom: '16px',
  },
  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: 500,
    color: '#8A8F9E',
    marginBottom: '8px',
  },
  hint: {
    fontSize: '12px',
    color: '#4A4F5E',
    marginTop: '6px',
  },
  sessionRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '14px 16px',
    background: '#0D1117',
    border: '1px solid #1E2733',
    borderRadius: '8px',
  },
  sessionDate: {
    fontSize: '13px',
    color: '#F4F4F0',
  },
  sessionSub: {
    fontSize: '12px',
    color: '#4A4F5E',
    marginTop: '3px',
  },
}

const css = `
  .p-input {
    width: 100%;
    padding: 11px 14px;
    background: #0D1117;
    border: 1px solid #1E2733;
    border-radius: 8px;
    color: #F4F4F0;
    font-size: 14px;
    font-family: inherit;
    outline: none;
    transition: border-color 0.2s;
    box-sizing: border-box;
    min-height: 44px;
  }

  .p-input:focus {
    border-color: #C9973A;
  }

  .p-btn {
    padding: 10px 20px;
    background: #C9973A;
    color: #0D1117;
    border: none;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    min-height: 44px;
    transition: background 0.2s;
  }

  .p-btn:hover { background: #E8B84B; }
  .p-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .p-revoke {
    padding: 7px 14px;
    background: none;
    border: 1px solid rgba(224, 85, 85, 0.3);
    border-radius: 7px;
    color: #E05555;
    font-size: 13px;
    font-family: inherit;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.15s;
    min-height: 44px;
  }

  .p-revoke:hover { background: rgba(224, 85, 85, 0.08); }

  .p-code-copy {
    padding: 8px 16px;
    background: rgba(201, 151, 58, 0.1);
    border: 1px solid rgba(201, 151, 58, 0.3);
    border-radius: 8px;
    color: #C9973A;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    white-space: nowrap;
    transition: background 0.15s;
    min-height: 36px;
  }

  .p-code-copy:hover { background: rgba(201, 151, 58, 0.2); }

  .p-error {
    background: rgba(224, 85, 85, 0.1);
    border: 1px solid rgba(224, 85, 85, 0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #E05555;
    margin-bottom: 16px;
  }

  .p-success {
    background: rgba(60, 179, 113, 0.1);
    border: 1px solid rgba(60, 179, 113, 0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #3CB371;
    margin-bottom: 16px;
  }

  .profile-top-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    margin-bottom: 20px;
  }

  @media (max-width: 768px) {
    .p-btn { width: 100%; }
    .profile-top-grid {
      grid-template-columns: 1fr;
    }
  }
`
