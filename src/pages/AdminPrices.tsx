import PageLoader from '../components/PageLoader'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../lib/api'
import { humanize } from '../lib/format'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const PRICES_KEY = 'sch_admin_prices'
const PRICES_TTL = 2 * 60 * 1000

interface AssetPrice {
  asset_id: string
  name: string
  symbol: string
  price: string | null
  recorded_at: string | null
  status: 'fresh' | 'stale' | 'never'
}
interface Section {
  data_type: string
  assets: AssetPrice[]
  fresh_count: number
  stale_count: number
  never_count: number
}
interface QueueItem {
  id: string
  status: string
  priority: number
  retry_count: number
  queued_at: string
  completed_at: string | null
  error: string | null
  asset_name: string
  symbol: string
  data_type: string
}
interface Queue {
  pending: number
  in_progress: number
  done: number
  failed: number
  recent: QueueItem[]
}
interface Alert {
  id: string
  type: string
  payload: Record<string, unknown>
  status: string
  retry_count: number
  created_at: string
}

const STATUS_COLOR: Record<string, string> = {
  fresh: '#3CB371',
  stale: '#C9973A',
  never: '#4A4F5E',
}

const QUEUE_COLOR: Record<string, string> = {
  pending:     '#C9973A',
  in_progress: '#7EA8F8',
  done:        '#3CB371',
  failed:      '#E05555',
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

function formatPrice(price: string | null): string {
  if (!price) return '-'
  const n = parseFloat(price)
  return n.toLocaleString('en-IN', { maximumFractionDigits: 4 })
}

function ChipStat({ label, count, color }: { label: string; count: number; color: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ ...S.dot, background: color }} />
      <span style={{ color, fontWeight: 600, fontSize: 14 }}>{count}</span>
      <span style={S.muted}>{label}</span>
    </div>
  )
}

function badge(variant: 'green' | 'red' | 'gold' | 'blue' | 'gray') {
  const colors = {
    green: { background: '#1a3326', color: '#3CB371' },
    red:   { background: '#3a1a1a', color: '#E05555' },
    gold:  { background: '#2a2010', color: '#C9973A' },
    blue:  { background: '#1a2033', color: '#7EA8F8' },
    gray:  { background: '#1E2733', color: '#6B7A90' },
  }
  return { ...S.badge, ...colors[variant] }
}

function queueBadge(status: string) {
  if (status === 'done')        return badge('green')
  if (status === 'failed')      return badge('red')
  if (status === 'in_progress') return badge('blue')
  if (status === 'pending')     return badge('gold')
  return badge('gray')
}

export default function AdminPrices() {
  const navigate = useNavigate()
  const [sections, setSections] = useState<Section[]>(() => {
    const c = readTTL<{ sections: Section[]; queue: Queue; alerts: Alert[] }>(PRICES_KEY, PRICES_TTL)
    return c?.sections ?? []
  })
  const [queue, setQueue]       = useState<Queue | null>(() => {
    const c = readTTL<{ sections: Section[]; queue: Queue; alerts: Alert[] }>(PRICES_KEY, PRICES_TTL)
    return c?.queue ?? null
  })
  const [alerts, setAlerts]     = useState<Alert[]>(() => {
    const c = readTTL<{ sections: Section[]; queue: Queue; alerts: Alert[] }>(PRICES_KEY, PRICES_TTL)
    return c?.alerts ?? []
  })
  const [loading, setLoading]   = useState(() =>
    readTTL<{ sections: Section[]; queue: Queue; alerts: Alert[] }>(PRICES_KEY, PRICES_TTL) === null
  )
  const [error, setError]       = useState<string | null>(null)

  useEffect(() => {
    api.get('/admin/prices/overview')
      .then(r => {
        const sections = r.data.sections as Section[]
        const queue    = r.data.queue as Queue
        const alerts   = r.data.alerts as Alert[]
        setSections(sections)
        setQueue(queue)
        setAlerts(alerts)
        writeTTL(PRICES_KEY, { sections, queue, alerts })
      })
      .catch(() => setError('Failed to load price data'))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <PageLoader />
  if (error)   return <div style={S.empty}>{error}</div>

  const totalAssets = sections.reduce((s, sec) => s + sec.assets.length, 0)

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <h1 style={S.heading}>Market Prices</h1>
        <p style={S.subheading}>
          Per-type price caches for {totalAssets} tracked assets. Prices fetched via the background worker queue.
        </p>
      </div>

      {/* Queue status bar */}
      {queue && (
        <div style={S.queueBar}>
          <div style={S.queueBarTitle}>Fetch Queue</div>
          <div style={S.queueStats}>
            <ChipStat label="Pending"     count={queue.pending}     color={QUEUE_COLOR.pending} />
            <ChipStat label="In progress" count={queue.in_progress} color={QUEUE_COLOR.in_progress} />
            <ChipStat label="Done"        count={queue.done}        color={QUEUE_COLOR.done} />
            <ChipStat label="Failed"      count={queue.failed}      color={QUEUE_COLOR.failed} />
          </div>
        </div>
      )}

      {/* Per-type cache sections */}
      {sections.map(sec => (
        <div key={sec.data_type} style={S.section}>
          <div style={S.sectionHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div>
                <div style={S.sectionTitle}>{humanize(sec.data_type)}</div>
                <div style={S.sectionSub}>{sec.assets.length} asset{sec.assets.length !== 1 ? 's' : ''} tracked</div>
              </div>
              <button
                style={S.historyBtn}
                onClick={() => navigate(`/admin/prices/history/${sec.data_type}`)}
              >
                History
              </button>
            </div>
            <div style={S.chips}>
              <ChipStat label="Fresh" count={sec.fresh_count} color="#3CB371" />
              <ChipStat label="Stale" count={sec.stale_count} color="#C9973A" />
              <ChipStat label="No data" count={sec.never_count} color="#4A4F5E" />
            </div>
          </div>

          {sec.assets.length === 0 ? (
            <div style={S.muted}>No assets of this type in catalog.</div>
          ) : (
            <table style={S.table}>
              <thead>
                <tr>
                  {['Asset', 'Symbol', 'Latest Price', 'Fetched', 'Age', 'Status'].map(h => (
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sec.assets.map(a => (
                  <tr key={a.asset_id} style={S.tr}>
                    <td style={{ ...S.td, color: '#E8E8E8', fontWeight: 500 }}>{a.name}</td>
                    <td style={{ ...S.td, fontFamily: 'monospace', color: '#C9973A' }}>{a.symbol ?? '-'}</td>
                    <td style={{ ...S.td, fontFamily: 'monospace', color: a.price ? '#E8E8E8' : '#4A4F5E' }}>
                      {formatPrice(a.price)}
                    </td>
                    <td style={S.td}>
                      {a.recorded_at
                        ? new Date(a.recorded_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
                        : <span style={S.muted}>-</span>}
                    </td>
                    <td style={S.td}>
                      {a.recorded_at ? timeAgo(a.recorded_at) : <span style={S.muted}>-</span>}
                    </td>
                    <td style={S.td}>
                      <span style={{ ...S.dot, background: STATUS_COLOR[a.status] }} />
                      <span style={{ color: STATUS_COLOR[a.status] }}>{humanize(a.status)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}

      {/* Recent queue activity */}
      {queue && queue.recent.length > 0 && (
        <div style={S.section}>
          <div style={{ marginBottom: 16 }}>
            <div style={S.sectionTitle}>Recent Queue Activity</div>
            <div style={S.sectionSub}>Last 30 fetch attempts.</div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ ...S.table, minWidth: 640 }}>
              <thead>
                <tr>
                  {['Asset', 'Symbol', 'Type', 'Priority', 'Status', 'Queued', 'Completed', 'Error'].map(h => (
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {queue.recent.map(item => (
                  <tr key={item.id} style={S.tr}>
                    <td style={{ ...S.td, color: '#E8E8E8' }}>{item.asset_name}</td>
                    <td style={{ ...S.td, fontFamily: 'monospace', color: '#C9973A' }}>{item.symbol}</td>
                    <td style={S.td}><span style={S.muted}>{humanize(item.data_type)}</span></td>
                    <td style={{ ...S.td, color: item.priority === 1 ? '#7EA8F8' : '#6B7A90' }}>
                      {item.priority === 1 ? 'High' : 'Normal'}
                    </td>
                    <td style={S.td}>
                      <span style={queueBadge(item.status)}>
                        {item.status}{item.retry_count > 0 ? ` (retry ${item.retry_count})` : ''}
                      </span>
                    </td>
                    <td style={{ ...S.td, ...S.muted }}>{timeAgo(item.queued_at)}</td>
                    <td style={{ ...S.td, ...S.muted }}>
                      {item.completed_at ? timeAgo(item.completed_at) : '-'}
                    </td>
                    <td style={{ ...S.td, color: '#E05555', fontSize: 11, maxWidth: 200 }}>
                      {item.error ? item.error.slice(0, 80) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Alerts */}
      <div style={S.section}>
        <div style={{ marginBottom: 16 }}>
          <div style={S.sectionTitle}>Recent Alerts</div>
          <div style={S.sectionSub}>Last 20 PRICE_FETCH_FAILED events.</div>
        </div>
        {alerts.length === 0 ? (
          <div style={{ ...S.muted, padding: '8px 0' }}>No alerts.</div>
        ) : (
          <table style={S.table}>
            <thead>
              <tr>
                {['Event', 'Details', 'Delivery', 'When'].map(h => (
                  <th key={h} style={S.th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {alerts.map(a => (
                <tr key={a.id} style={S.tr}>
                  <td style={{ ...S.td, color: '#C9973A' }}>{humanize(a.type)}</td>
                  <td style={S.td}>
                    <span style={S.muted}>
                      {Object.entries(a.payload)
                        .filter(([k]) => k !== 'error')
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(' · ')}
                    </span>
                    {a.payload.error != null && (
                      <div style={{ color: '#E05555', fontSize: 11, marginTop: 2 }}>
                        {String(a.payload.error).slice(0, 100)}
                      </div>
                    )}
                  </td>
                  <td style={S.td}>
                    <span style={badge(a.status === 'sent' ? 'green' : a.status === 'failed' ? 'red' : 'gray')}>
                      {a.status}{a.retry_count > 0 ? ` (retry ${a.retry_count})` : ''}
                    </span>
                  </td>
                  <td style={{ ...S.td, ...S.muted }}>{timeAgo(a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page:        { padding: '32px 40px', width: '100%', boxSizing: 'border-box' },
  pageHeader:  { marginBottom: 20 },
  heading:     { fontSize: 22, fontWeight: 600, color: '#E8E8E8', margin: 0 },
  subheading:  { fontSize: 13, color: '#4A4F5E', margin: '6px 0 0' },

  queueBar:      { background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, padding: '16px 24px', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' },
  queueBarTitle: { fontSize: 12, fontWeight: 600, color: '#6B7A90', textTransform: 'uppercase', letterSpacing: 0.6, minWidth: 100 },
  queueStats:    { display: 'flex', gap: 24, flexWrap: 'wrap' },

  section:       { background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, padding: 24, marginBottom: 20 },
  sectionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, gap: 16, flexWrap: 'wrap' },
  sectionTitle:  { fontSize: 12, fontWeight: 600, color: '#6B7A90', textTransform: 'uppercase', letterSpacing: 0.6 },
  sectionSub:    { fontSize: 12, color: '#4A4F5E', marginTop: 4 },
  chips:         { display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' },

  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:    { textAlign: 'left', color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '6px 12px', borderBottom: '1px solid #1E2733', whiteSpace: 'nowrap' },
  tr:    { borderBottom: '1px solid #111820' },
  td:    { padding: '10px 12px', color: '#B0B8C8', verticalAlign: 'middle' },

  historyBtn: { background: 'none', border: '1px solid #1E2733', color: '#C9973A', borderRadius: 8, padding: '5px 14px', cursor: 'pointer', fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap' },
  badge: { padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap' },
  dot:   { display: 'inline-block', width: 7, height: 7, borderRadius: '50%', marginRight: 6 },
  muted: { color: '#4A4F5E', fontSize: 12 },
  empty: { padding: 40, color: '#4A4F5E', fontSize: 13 },
}
