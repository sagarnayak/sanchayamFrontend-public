import PageLoader from '../components/PageLoader'
import { useEffect, useState } from 'react'
import api from '../lib/api'
import { humanize } from '../lib/format'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const NOTIF_KEY = 'sch_admin_notifications'
const NOTIF_TTL = 5 * 60 * 1000

interface RoutingEntry {
  notification_type: string
  channel_name: string
  is_active: boolean
  last_triggered_at: string | null
  triggered_7d: number
  sent_7d: number
}

interface Channel {
  name: string
  channel_type: string
  recipient_type: string
  recipient_label: string
  is_active: boolean
  routing: RoutingEntry[]
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}


export default function AdminNotifications() {
  const [channels, setChannels] = useState<Channel[]>(() =>
    readTTL<Channel[]>(NOTIF_KEY, NOTIF_TTL) ?? []
  )
  const [loading, setLoading]   = useState(() =>
    readTTL<Channel[]>(NOTIF_KEY, NOTIF_TTL) === null
  )
  const [error, setError]       = useState<string | null>(null)
  const [toggling, setToggling] = useState<string | null>(null)

  useEffect(() => {
    api.get('/admin/notifications/overview')
      .then(r => {
        const list = r.data.channels as Channel[]
        setChannels(list)
        writeTTL(NOTIF_KEY, list)
      })
      .catch(() => setError('Failed to load notification config'))
      .finally(() => setLoading(false))
  }, [])

  async function toggleRouting(type: string, currentActive: boolean) {
    setToggling(type)
    try {
      await api.patch(`/admin/notifications/routing/${encodeURIComponent(type)}`, {
        is_active: !currentActive,
      })
      setChannels(prev => {
        const updated = prev.map(ch => ({
          ...ch,
          routing: ch.routing.map(r =>
            r.notification_type === type ? { ...r, is_active: !currentActive } : r
          ),
        }))
        writeTTL(NOTIF_KEY, updated)
        return updated
      })
    } catch {
      // silently ignore - state stays as-is
    } finally {
      setToggling(null)
    }
  }

  if (loading) return <PageLoader />
  if (error)   return <div style={S.empty}>{error}</div>

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <h1 style={S.heading}>Notifications</h1>
        <p style={S.subheading}>Delivery channels and event routing. Each event type is routed to a channel that knows who to notify and how.</p>
      </div>

      <div style={S.list}>
        {channels.map(ch => (
          <div key={ch.name} style={S.card}>

            {/* Channel header */}
            <div style={S.cardTop}>
              <div>
                <div style={S.channelName}>{humanize(ch.name)}</div>
                <div style={S.channelMeta}>
                  <span style={S.metaChip}>{humanize(ch.channel_type)}</span>
                  <span style={S.metaSep}>&middot;</span>
                  <span style={S.metaText}>{humanize(ch.recipient_type)}</span>
                  <span style={S.metaSep}>&middot;</span>
                  <span style={{ ...S.metaText, color: '#B0B8C8' }}>{ch.recipient_label}</span>
                </div>
              </div>
              <span style={ch.is_active ? S.badgeGreen : S.badgeRed}>
                {ch.is_active ? 'Active' : 'Inactive'}
              </span>
            </div>

            <div style={S.divider} />

            {/* Routing table */}
            <div style={S.routingLabel}>Event routing</div>

            {ch.routing.length === 0 ? (
              <div style={S.muted}>No event types routed to this channel.</div>
            ) : (
              <table style={S.table}>
                <thead>
                  <tr>
                    {['Event', 'Fired (7d)', 'Delivered (7d)', 'Last triggered', 'Status'].map(h => (
                      <th key={h} style={S.th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ch.routing.map(r => (
                    <tr key={r.notification_type} style={S.tr}>
                      <td style={S.td}>
                        {humanize(r.notification_type)}
                      </td>
                      <td style={S.td}>
                        {r.triggered_7d > 0
                          ? <span style={{ color: '#E05555' }}>{r.triggered_7d}</span>
                          : <span style={S.muted}>0</span>}
                      </td>
                      <td style={S.td}>
                        {r.sent_7d > 0
                          ? <span style={{ color: '#3CB371' }}>{r.sent_7d}</span>
                          : <span style={S.muted}>0</span>}
                      </td>
                      <td style={{ ...S.td, ...S.muted }}>
                        {r.last_triggered_at ? timeAgo(r.last_triggered_at) : '-'}
                      </td>
                      <td style={S.td}>
                        <button
                          style={r.is_active ? S.toggleActive : S.toggleMuted}
                          disabled={toggling === r.notification_type}
                          onClick={() => toggleRouting(r.notification_type, r.is_active)}
                        >
                          {r.is_active ? 'Active' : 'Muted'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

          </div>
        ))}

        {channels.length === 0 && (
          <div style={S.muted}>No notification channels configured.</div>
        )}
      </div>
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page: {
    padding: '32px 40px',
    width: '100%',
    boxSizing: 'border-box',
  },
  pageHeader: {
    marginBottom: 28,
  },
  heading: {
    fontSize: 22,
    fontWeight: 600,
    color: '#E8E8E8',
    margin: 0,
  },
  subheading: {
    fontSize: 13,
    color: '#4A4F5E',
    margin: '6px 0 0',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  card: {
    background: '#161C26',
    border: '1px solid #1E2733',
    borderRadius: 12,
    padding: 24,
  },
  cardTop: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    gap: 16,
  },
  channelName: {
    fontFamily: 'monospace',
    fontSize: 15,
    fontWeight: 600,
    color: '#E8E8E8',
    marginBottom: 8,
  },
  channelMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  metaChip: {
    fontSize: 11,
    color: '#8A9AB0',
    background: '#1E2733',
    padding: '2px 8px',
    borderRadius: 20,
    fontFamily: 'monospace',
  },
  metaSep: {
    color: '#2A3040',
  },
  metaText: {
    fontSize: 12,
    color: '#4A4F5E',
  },
  badgeGreen: {
    padding: '3px 10px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 500,
    background: '#1a3326',
    color: '#3CB371',
    whiteSpace: 'nowrap',
  },
  badgeRed: {
    padding: '3px 10px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 500,
    background: '#3a1a1a',
    color: '#E05555',
    whiteSpace: 'nowrap',
  },
  divider: {
    borderTop: '1px solid #1E2733',
    marginBottom: 16,
  },
  routingLabel: {
    fontSize: 11,
    fontWeight: 600,
    color: '#6B7A90',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 12,
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: 13,
  },
  th: {
    textAlign: 'left',
    color: '#4A4F5E',
    fontWeight: 500,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    padding: '6px 12px',
    borderBottom: '1px solid #1E2733',
  },
  tr: {
    borderBottom: '1px solid #111820',
  },
  td: {
    padding: '10px 12px',
    color: '#B0B8C8',
    verticalAlign: 'middle',
  },
  toggleActive: {
    padding: '3px 12px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 500,
    border: '1px solid #1a3326',
    background: '#1a3326',
    color: '#3CB371',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  toggleMuted: {
    padding: '3px 12px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 500,
    border: '1px solid #2A3040',
    background: 'transparent',
    color: '#4A4F5E',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  muted: {
    color: '#4A4F5E',
    fontSize: 12,
  },
  empty: {
    padding: 40,
    color: '#4A4F5E',
    fontSize: 13,
  },
}
