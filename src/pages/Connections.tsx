import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import api from '../lib/api'
import ConfirmDialog from '../components/ConfirmDialog'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const CONN_KEY = 'sch_connections'
const CONN_TTL = 5 * 60 * 1000

interface Connection {
  id: string
  status: 'pending' | 'active'
  access_level: 'view' | 'edit' | null
  requested_at: string
  responded_at: string | null
  requester_id: string
  owner_id: string
  requester_name: string
  requester_code: string
  owner_name: string
  owner_code: string
}

export default function Connections() {
  const { user } = useAuth()
  const [connections, setConnections] = useState<Connection[]>(() =>
    readTTL<Connection[]>(CONN_KEY, CONN_TTL) ?? []
  )
  const [loading, setLoading] = useState(() =>
    readTTL<Connection[]>(CONN_KEY, CONN_TTL) === null
  )

  const [profileCode, setProfileCode] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [sendSuccess, setSendSuccess] = useState<string | null>(null)

  // approve flow: pick access level inline
  const [approving, setApproving] = useState<string | null>(null)
  const [approveLevel, setApproveLevel] = useState<'view' | 'edit'>('view')

  const [disconnectTarget, setDisconnectTarget] = useState<Connection | null>(null)

  const load = useCallback(() => {
    api.get('/connections')
      .then(res => {
        setConnections(res.data)
        writeTTL(CONN_KEY, res.data)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const incoming = connections.filter(c => c.status === 'pending' && c.owner_id === user?.id)
  const sent = connections.filter(c => c.status === 'pending' && c.requester_id === user?.id)
  const active = connections.filter(c => c.status === 'active')

  const sendRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    setSendError(null)
    setSendSuccess(null)
    setSending(true)
    try {
      await api.post('/connections/request', { profile_code: profileCode.trim().toUpperCase() })
      setSendSuccess(`Request sent.`)
      setProfileCode('')
      load()
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setSendError(msg ?? 'Failed to send request.')
    } finally {
      setSending(false)
    }
  }

  const approve = async (id: string) => {
    try {
      await api.patch(`/connections/${id}/approve`, { access_level: approveLevel })
      setApproving(null)
      load()
    } catch {}
  }

  const remove = async (id: string) => {
    try {
      await api.delete(`/connections/${id}`)
      load()
    } catch {}
    setDisconnectTarget(null)
  }

  const otherName = (c: Connection) =>
    c.requester_id === user?.id ? c.owner_name : c.requester_name

  const otherCode = (c: Connection) =>
    c.requester_id === user?.id ? c.owner_code : c.requester_code

  return (
    <div style={styles.page}>
      <style>{css}</style>
      <div style={styles.inner}>
        <h1 style={styles.title}>Connections</h1>

        {/* Send request */}
        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>Add connection</h2>
          <form onSubmit={sendRequest} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', flexWrap: 'wrap' as const }}>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <input
                className="c-input"
                type="text"
                placeholder="Profile code (e.g. DXE-5513)"
                value={profileCode}
                onChange={e => setProfileCode(e.target.value)}
                required
              />
            </div>
            <button className="c-btn" type="submit" disabled={sending}>
              {sending ? 'Sending...' : 'Send request'}
            </button>
          </form>
          {sendError && <div className="c-error" style={{ marginTop: '12px' }}>{sendError}</div>}
          {sendSuccess && <div className="c-success" style={{ marginTop: '12px' }}>{sendSuccess}</div>}
          <p style={styles.hint}>Ask the other person for their profile code. You can find yours on the Profile page.</p>
        </section>

        {/* Incoming requests */}
        {incoming.length > 0 && (
          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>Incoming requests</h2>
            <div style={styles.list}>
              {incoming.map(c => (
                <div key={c.id} style={styles.row}>
                  <div style={styles.rowInfo}>
                    <div style={styles.rowName}>{c.requester_name}</div>
                    <div style={styles.rowCode}>{c.requester_code}</div>
                  </div>
                  {approving === c.id ? (
                    <div style={styles.approveInline}>
                      <span style={styles.approveLabel}>Access level:</span>
                      <button
                        className={approveLevel === 'view' ? 'c-pill c-pill--active' : 'c-pill'}
                        onClick={() => setApproveLevel('view')}
                        type="button"
                      >
                        View
                      </button>
                      <button
                        className={approveLevel === 'edit' ? 'c-pill c-pill--active' : 'c-pill'}
                        onClick={() => setApproveLevel('edit')}
                        type="button"
                      >
                        Edit
                      </button>
                      <button className="c-btn-sm c-btn-green" onClick={() => approve(c.id)}>Confirm</button>
                      <button className="c-btn-sm c-btn-muted" onClick={() => setApproving(null)}>Cancel</button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button className="c-btn-sm c-btn-green" onClick={() => { setApproving(c.id); setApproveLevel('view') }}>
                        Approve
                      </button>
                      <button className="c-btn-sm c-btn-danger" onClick={() => setDisconnectTarget(c)}>
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Sent requests */}
        {sent.length > 0 && (
          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>Sent requests</h2>
            <div style={styles.list}>
              {sent.map(c => (
                <div key={c.id} style={styles.row}>
                  <div style={styles.rowInfo}>
                    <div style={styles.rowName}>{c.owner_name}</div>
                    <div style={styles.rowCode}>{c.owner_code}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span style={styles.statusPending}>Pending</span>
                    <button className="c-btn-sm c-btn-muted" onClick={() => setDisconnectTarget(c)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Active connections */}
        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>Active connections</h2>
          {loading ? (
            <p style={styles.muted}>Loading...</p>
          ) : active.length === 0 ? (
            <p style={styles.muted}>No active connections yet.</p>
          ) : (
            <div style={styles.list}>
              {active.map(c => {
                const iAmOwner = c.owner_id === user?.id
                return (
                  <div key={c.id} style={styles.row}>
                    <div style={styles.rowInfo}>
                      <div style={styles.rowName}>{otherName(c)}</div>
                      <div style={styles.rowCode}>{otherCode(c)}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <span style={styles.accessBadge}>
                        {iAmOwner ? `They have ${c.access_level} access` : `You have ${c.access_level} access`}
                      </span>
                      <button className="c-btn-sm c-btn-danger" onClick={() => setDisconnectTarget(c)}>
                        Disconnect
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

      </div>

      {disconnectTarget && (
        <ConfirmDialog
          message={
            disconnectTarget.status === 'pending' && disconnectTarget.owner_id === user?.id
              ? `Reject connection request from ${disconnectTarget.requester_name}?`
              : disconnectTarget.status === 'pending'
              ? `Cancel your request to ${disconnectTarget.owner_name}?`
              : `Disconnect from ${otherName(disconnectTarget)}?`
          }
          confirmLabel={
            disconnectTarget.status === 'pending' && disconnectTarget.requester_id === user?.id
              ? 'Cancel'
              : disconnectTarget.status === 'pending'
              ? 'Reject'
              : 'Disconnect'
          }
          onConfirm={() => remove(disconnectTarget.id)}
          onCancel={() => setDisconnectTarget(null)}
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
    maxWidth: '800px',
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
  hint: {
    fontSize: '12px',
    color: '#4A4F5E',
    marginTop: '10px',
  },
  muted: {
    color: '#4A4F5E',
    fontSize: '14px',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    padding: '14px 16px',
    background: '#0D1117',
    border: '1px solid #1E2733',
    borderRadius: '8px',
    flexWrap: 'wrap' as const,
  },
  rowInfo: {
    flex: 1,
  },
  rowName: {
    fontSize: '14px',
    color: '#F4F4F0',
    fontWeight: 500,
  },
  rowCode: {
    fontSize: '12px',
    color: '#4A4F5E',
    fontFamily: 'monospace',
    marginTop: '3px',
  },
  approveInline: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap' as const,
  },
  approveLabel: {
    fontSize: '13px',
    color: '#8A8F9E',
  },
  statusPending: {
    fontSize: '12px',
    color: '#C9973A',
    fontWeight: 600,
  },
  accessBadge: {
    fontSize: '12px',
    color: '#4A4F5E',
  },
}

const css = `
  .c-input {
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

  .c-input:focus { border-color: #C9973A; }

  .c-btn {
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
    white-space: nowrap;
    transition: background 0.2s;
  }

  .c-btn:hover { background: #E8B84B; }
  .c-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .c-btn-sm {
    padding: 6px 14px;
    border-radius: 7px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    border: 1px solid;
    background: none;
    transition: background 0.15s;
    min-height: 36px;
    white-space: nowrap;
  }

  .c-btn-green { color: #3CB371; border-color: rgba(60,179,113,0.3); }
  .c-btn-green:hover { background: rgba(60,179,113,0.1); }

  .c-btn-danger { color: #E05555; border-color: rgba(224,85,85,0.3); }
  .c-btn-danger:hover { background: rgba(224,85,85,0.08); }

  .c-btn-muted { color: #8A8F9E; border-color: #1E2733; }
  .c-btn-muted:hover { background: rgba(255,255,255,0.04); }

  .c-pill {
    padding: 5px 12px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    border: 1px solid #1E2733;
    background: none;
    color: #8A8F9E;
    transition: all 0.15s;
    min-height: 32px;
  }

  .c-pill--active {
    border-color: rgba(201,151,58,0.4);
    background: rgba(201,151,58,0.1);
    color: #C9973A;
  }

  .c-error {
    background: rgba(224,85,85,0.1);
    border: 1px solid rgba(224,85,85,0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #E05555;
  }

  .c-success {
    background: rgba(60,179,113,0.1);
    border: 1px solid rgba(60,179,113,0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #3CB371;
  }
`
