import { useState, useEffect, useCallback, useRef } from 'react'
import api from '../lib/api'
import ConfirmDialog from '../components/ConfirmDialog'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const USERS_KEY   = 'sch_admin_users'
const INVITES_KEY = 'sch_admin_invites'
const ADMIN_TTL   = 2 * 60 * 1000

interface User {
  id: string
  profile_code: string
  email: string
  name: string
  base_currency: string
  is_suspended: boolean
  is_deleted: boolean
  created_at: string
}

interface Invitation {
  id: string
  label: string | null
  email: string | null
  expires_at: string
  used_at: string | null
  created_at: string
}

interface CreatedInvite {
  token: string
  label: string | null
  email: string | null
  expires_at: string
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function inviteStatus(inv: Invitation): { label: string; color: string } {
  if (inv.used_at) return { label: 'Used', color: '#4A4F5E' }
  if (new Date(inv.expires_at) < new Date()) return { label: 'Expired', color: '#4A4F5E' }
  return { label: 'Active', color: '#3CB371' }
}

function userStatus(u: User): { label: string; color: string } {
  if (u.is_deleted) return { label: 'Deleted', color: '#E05555' }
  if (u.is_suspended) return { label: 'Suspended', color: '#C9973A' }
  return { label: 'Active', color: '#3CB371' }
}

function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const copy = () => {
    const doCopy = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      setCopied(true)
      timerRef.current = setTimeout(() => setCopied(false), 2000)
    }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).then(doCopy)
    } else {
      const ta = document.createElement('textarea')
      ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.focus(); ta.select()
      document.execCommand('copy'); document.body.removeChild(ta)
      doCopy()
    }
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <span style={{ fontFamily: 'monospace', fontSize: '13px', color: '#C9973A', fontWeight: 600, letterSpacing: '0.05em' }}>{code}</span>
      <button className="a-code-copy" onClick={copy}>{copied ? '✓' : 'Copy'}</button>
    </div>
  )
}

export default function Admin() {
  const [users, setUsers] = useState<User[]>(() =>
    readTTL<User[]>(USERS_KEY, ADMIN_TTL) ?? []
  )
  const [usersLoading, setUsersLoading] = useState(() =>
    readTTL<User[]>(USERS_KEY, ADMIN_TTL) === null
  )
  const [userAction, setUserAction] = useState<{ id: string; action: 'suspend' | 'activate' | 'delete' } | null>(null)

  const [invitations, setInvitations] = useState<Invitation[]>(() =>
    readTTL<Invitation[]>(INVITES_KEY, ADMIN_TTL) ?? []
  )
  const [invitesLoading, setInvitesLoading] = useState(() =>
    readTTL<Invitation[]>(INVITES_KEY, ADMIN_TTL) === null
  )
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null)

  const [invLabel, setInvLabel] = useState('')
  const [invEmail, setInvEmail] = useState('')
  const [invSendEmail, setInvSendEmail] = useState(false)
  const [invCreating, setInvCreating] = useState(false)
  const [invError, setInvError] = useState<string | null>(null)
  const [createdInvite, setCreatedInvite] = useState<CreatedInvite | null>(null)
  const [copied, setCopied] = useState(false)

  const loadUsers = useCallback(() => {
    api.get('/admin/users')
      .then(res => {
        const list = res.data as User[]
        setUsers(list)
        writeTTL(USERS_KEY, list)
      })
      .catch(() => {})
      .finally(() => setUsersLoading(false))
  }, [])

  const loadInvites = useCallback(() => {
    api.get('/admin/invitations')
      .then(res => {
        const list = res.data as Invitation[]
        setInvitations(list)
        writeTTL(INVITES_KEY, list)
      })
      .catch(() => {})
      .finally(() => setInvitesLoading(false))
  }, [])

  useEffect(() => { loadUsers(); loadInvites() }, [loadUsers, loadInvites])

  const confirmUserAction = async () => {
    if (!userAction) return
    const { id, action } = userAction
    try {
      await api.patch(`/admin/users/${id}/${action}`)
      loadUsers()
    } catch {}
    setUserAction(null)
  }

  const createInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    setInvError(null)
    setCreatedInvite(null)
    setInvCreating(true)
    try {
      const res = await api.post('/admin/invitations', {
        label: invLabel.trim() || undefined,
        email: invEmail.trim() || undefined,
        send_email: invSendEmail && !!invEmail.trim(),
      })
      setCreatedInvite(res.data)
      setInvLabel('')
      setInvEmail('')
      setInvSendEmail(false)
      loadInvites()
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setInvError(msg ?? 'Failed to create invitation')
    } finally {
      setInvCreating(false)
    }
  }

  const revokeInvite = async (id: string) => {
    try {
      await api.delete(`/admin/invitations/${id}`)
      setInvitations(prev => {
        const updated = prev.filter(i => i.id !== id)
        writeTTL(INVITES_KEY, updated)
        return updated
      })
    } catch {}
    setRevokeTarget(null)
  }

  const inviteLink = createdInvite
    ? `${window.location.origin}/invite/${createdInvite.token}`
    : ''

  const copyLink = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(inviteLink).then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
    } else {
      const ta = document.createElement('textarea')
      ta.value = inviteLink
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const actionLabel = (action: string) =>
    action === 'suspend' ? 'Suspend this user? They will be signed out immediately.'
    : action === 'activate' ? 'Reactivate this user?'
    : 'Delete this user? This cannot be undone.'

  const actionConfirmLabel = (action: string) =>
    action === 'suspend' ? 'Suspend' : action === 'activate' ? 'Activate' : 'Delete'

  return (
    <div style={styles.page}>
      <style>{css}</style>
      <div style={styles.inner}>

        <h1 style={styles.title}>Admin</h1>

        {/* Users */}
        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>Users</h2>
          {usersLoading ? (
            <p style={styles.muted}>Loading...</p>
          ) : users.length === 0 ? (
            <p style={styles.muted}>No users yet.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Code</th>
                    <th>Currency</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => {
                    const status = userStatus(u)
                    return (
                      <tr key={u.id}>
                        <td>{u.name}</td>
                        <td style={{ color: '#8A8F9E' }}>{u.email}</td>
                        <td><CopyCode code={u.profile_code} /></td>
                        <td>{u.base_currency}</td>
                        <td>
                          <span style={{ color: status.color, fontWeight: 600, fontSize: '12px' }}>
                            {status.label}
                          </span>
                        </td>
                        <td style={{ color: '#8A8F9E', fontSize: '12px' }}>{formatDate(u.created_at)}</td>
                        <td>
                          {!u.is_deleted && (
                            <div style={{ display: 'flex', gap: '8px' }}>
                              {u.is_suspended ? (
                                <button className="a-btn-sm a-btn-green" onClick={() => setUserAction({ id: u.id, action: 'activate' })}>
                                  Activate
                                </button>
                              ) : (
                                <button className="a-btn-sm a-btn-warn" onClick={() => setUserAction({ id: u.id, action: 'suspend' })}>
                                  Suspend
                                </button>
                              )}
                              <button className="a-btn-sm a-btn-danger" onClick={() => setUserAction({ id: u.id, action: 'delete' })}>
                                Delete
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Invitations */}
        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>Invitations</h2>

          {/* Create form */}
          <form onSubmit={createInvite} style={styles.invForm}>
            <div className="inv-fields">
              <div style={styles.field}>
                <label style={styles.label}>Label <span style={styles.optional}>(optional)</span></label>
                <input className="a-input" type="text" placeholder="e.g. John's invite" value={invLabel} onChange={e => setInvLabel(e.target.value)} />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Email <span style={styles.optional}>(optional)</span></label>
                <input className="a-input" type="email" placeholder="recipient@example.com" value={invEmail} onChange={e => setInvEmail(e.target.value)} />
              </div>
            </div>
            {invEmail.trim() && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <input
                  type="checkbox"
                  id="send-email"
                  checked={invSendEmail}
                  onChange={e => setInvSendEmail(e.target.checked)}
                  style={{ cursor: 'pointer', accentColor: '#C9973A' }}
                />
                <label htmlFor="send-email" style={{ ...styles.label, margin: 0, cursor: 'pointer' }}>
                  Send invite email
                </label>
              </div>
            )}
            {invError && <div className="a-error">{invError}</div>}
            <button className="a-btn" type="submit" disabled={invCreating}>
              {invCreating ? 'Creating...' : 'Create invite'}
            </button>
          </form>

          {/* Created invite - show raw token */}
          {createdInvite && (
            <div style={styles.tokenBox}>
              <div style={styles.tokenLabel}>
                Invite created{createdInvite.label ? ` for ${createdInvite.label}` : ''} - share this link:
              </div>
              <div style={styles.tokenRow}>
                <code style={styles.tokenText}>{inviteLink}</code>
                <button className="a-btn-copy" onClick={copyLink}>
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <div style={styles.tokenExpiry}>Expires {formatDate(createdInvite.expires_at)}</div>
            </div>
          )}

          {/* Invite list */}
          {invitesLoading ? (
            <p style={styles.muted}>Loading...</p>
          ) : invitations.length === 0 ? (
            <p style={styles.muted}>No invitations yet.</p>
          ) : (
            <div style={{ overflowX: 'auto', marginTop: '20px' }}>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Expires</th>
                    <th>Created</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {invitations.map(inv => {
                    const status = inviteStatus(inv)
                    const isRevokable = !inv.used_at && new Date(inv.expires_at) > new Date()
                    return (
                      <tr key={inv.id}>
                        <td>{inv.label ?? <span style={{ color: '#4A4F5E' }}>-</span>}</td>
                        <td style={{ color: '#8A8F9E' }}>{inv.email ?? <span style={{ color: '#4A4F5E' }}>-</span>}</td>
                        <td>
                          <span style={{ color: status.color, fontWeight: 600, fontSize: '12px' }}>
                            {status.label}
                          </span>
                        </td>
                        <td style={{ color: '#8A8F9E', fontSize: '12px' }}>{formatDate(inv.expires_at)}</td>
                        <td style={{ color: '#8A8F9E', fontSize: '12px' }}>{formatDate(inv.created_at)}</td>
                        <td>
                          {isRevokable && (
                            <button className="a-btn-sm a-btn-danger" onClick={() => setRevokeTarget(inv.id)}>
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

      </div>

      {userAction && (
        <ConfirmDialog
          message={actionLabel(userAction.action)}
          confirmLabel={actionConfirmLabel(userAction.action)}
          onConfirm={confirmUserAction}
          onCancel={() => setUserAction(null)}
        />
      )}

      {revokeTarget && (
        <ConfirmDialog
          message="Revoke this invitation? The link will stop working immediately."
          confirmLabel="Revoke"
          onConfirm={() => revokeInvite(revokeTarget)}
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
    maxWidth: '1100px',
  },
  title: {
    fontSize: '22px',
    fontWeight: 600,
    marginBottom: '32px',
  },
  card: {
    background: '#161C26',
    border: '1px solid #1E2733',
    borderRadius: '12px',
    padding: '28px',
    marginBottom: '20px',
  },
  sectionTitle: {
    fontSize: '15px',
    fontWeight: 600,
    marginBottom: '20px',
    color: '#F4F4F0',
  },
  field: {
    marginBottom: '0',
  },
  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: 500,
    color: '#8A8F9E',
    marginBottom: '8px',
  },
  optional: {
    fontWeight: 400,
    color: '#4A4F5E',
  },
  muted: {
    color: '#4A4F5E',
    fontSize: '14px',
  },
  invForm: {
    borderBottom: '1px solid #1E2733',
    paddingBottom: '20px',
    marginBottom: '4px',
  },
  tokenBox: {
    marginTop: '16px',
    background: 'rgba(60, 179, 113, 0.06)',
    border: '1px solid rgba(60, 179, 113, 0.25)',
    borderRadius: '10px',
    padding: '16px 18px',
  },
  tokenLabel: {
    fontSize: '13px',
    color: '#3CB371',
    marginBottom: '10px',
    fontWeight: 500,
  },
  tokenRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexWrap: 'wrap' as const,
  },
  tokenText: {
    flex: 1,
    fontSize: '13px',
    color: '#F4F4F0',
    wordBreak: 'break-all' as const,
    fontFamily: 'monospace',
  },
  tokenExpiry: {
    fontSize: '12px',
    color: '#4A4F5E',
    marginTop: '8px',
  },
}

const css = `
  .a-input {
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

  .a-input:focus { border-color: #C9973A; }

  .a-btn {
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

  .a-btn:hover { background: #E8B84B; }
  .a-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .a-code-copy {
    padding: 3px 8px;
    background: rgba(201, 151, 58, 0.08);
    border: 1px solid rgba(201, 151, 58, 0.25);
    border-radius: 5px;
    color: #C9973A;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    transition: background 0.15s;
    white-space: nowrap;
  }

  .a-code-copy:hover { background: rgba(201, 151, 58, 0.18); }

  .a-btn-copy {
    padding: 6px 14px;
    background: rgba(201, 151, 58, 0.12);
    color: #C9973A;
    border: 1px solid rgba(201, 151, 58, 0.3);
    border-radius: 7px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    white-space: nowrap;
    transition: background 0.15s;
    min-height: 36px;
  }

  .a-btn-copy:hover { background: rgba(201, 151, 58, 0.2); }

  .a-btn-sm {
    padding: 5px 12px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    border: 1px solid;
    background: none;
    transition: background 0.15s;
    min-height: 32px;
    white-space: nowrap;
  }

  .a-btn-warn { color: #C9973A; border-color: rgba(201, 151, 58, 0.3); }
  .a-btn-warn:hover { background: rgba(201, 151, 58, 0.1); }

  .a-btn-green { color: #3CB371; border-color: rgba(60, 179, 113, 0.3); }
  .a-btn-green:hover { background: rgba(60, 179, 113, 0.1); }

  .a-btn-danger { color: #E05555; border-color: rgba(224, 85, 85, 0.3); }
  .a-btn-danger:hover { background: rgba(224, 85, 85, 0.08); }

  .a-error {
    background: rgba(224, 85, 85, 0.1);
    border: 1px solid rgba(224, 85, 85, 0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #E05555;
    margin-bottom: 14px;
  }

  .a-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }

  .a-table th {
    text-align: left;
    padding: 10px 14px;
    font-size: 12px;
    font-weight: 600;
    color: #4A4F5E;
    border-bottom: 1px solid #1E2733;
    white-space: nowrap;
  }

  .a-table td {
    padding: 12px 14px;
    border-bottom: 1px solid #1E2733;
    color: #F4F4F0;
    vertical-align: middle;
  }

  .a-table tr:last-child td {
    border-bottom: none;
  }

  .a-table tr:hover td {
    background: rgba(255,255,255,0.02);
  }

  .inv-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    margin-bottom: 14px;
  }

  @media (max-width: 768px) {
    .inv-fields {
      grid-template-columns: 1fr;
    }

    .a-btn { width: 100%; }

    .a-table th:nth-child(4),
    .a-table td:nth-child(4),
    .a-table th:nth-child(5),
    .a-table td:nth-child(5) {
      display: none;
    }
  }
`
