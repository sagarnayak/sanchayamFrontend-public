import PageLoader from '../components/PageLoader'
import { useEffect, useState } from 'react'
import api from '../lib/api'
import { humanize } from '../lib/format'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const FX_KEY = 'sch_admin_fx'
const FX_TTL = 2 * 60 * 1000

interface Rate {
  currency_code: string
  currency_name: string
  symbol: string
  rate_vs_usd: string | null
  fetched_at: string | null
  status: 'fresh' | 'stale' | 'never'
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

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

function formatRate(rate: string | null): string {
  if (!rate) return '-'
  const n = parseFloat(rate)
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return n.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')
}

function badge(variant: 'green' | 'red' | 'gray') {
  const colors = {
    green: { background: '#1a3326', color: '#3CB371' },
    red:   { background: '#3a1a1a', color: '#E05555' },
    gray:  { background: '#1E2733', color: '#6B7A90' },
  }
  return { ...S.badge, ...colors[variant] }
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

export default function AdminFx() {
  const [rates, setRates] = useState<Rate[]>(() => {
    const c = readTTL<{ rates: Rate[]; alerts: Alert[] }>(FX_KEY, FX_TTL)
    return c?.rates ?? []
  })
  const [alerts, setAlerts] = useState<Alert[]>(() => {
    const c = readTTL<{ rates: Rate[]; alerts: Alert[] }>(FX_KEY, FX_TTL)
    return c?.alerts ?? []
  })
  const [loading, setLoading] = useState(() =>
    readTTL<{ rates: Rate[]; alerts: Alert[] }>(FX_KEY, FX_TTL) === null
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.get('/admin/fx/overview')
      .then(r => {
        const rates = r.data.rates as Rate[]
        const alerts = r.data.alerts as Alert[]
        setRates(rates)
        setAlerts(alerts)
        writeTTL(FX_KEY, { rates, alerts })
      })
      .catch(() => setError('Failed to load FX data'))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <PageLoader />
  if (error) return <div style={S.empty}>{error}</div>

  const freshCount = rates.filter(r => r.status === 'fresh').length
  const staleCount = rates.filter(r => r.status === 'stale').length
  const neverCount = rates.filter(r => r.status === 'never').length

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <h1 style={S.heading}>FX Rates</h1>
        <p style={S.subheading}>Cached foreign exchange rates stored as currency / USD. Refreshed hourly when stale.</p>
      </div>

      {/* Rate cache */}
      <div style={S.section}>
        <div style={S.sectionHeader}>
          <div>
            <div style={S.sectionTitle}>Rate Cache</div>
            <div style={S.sectionSub}>One rate per currency. Cross-rates derived at query time via division.</div>
          </div>
          <div style={S.chips}>
            <ChipStat label="Fresh" count={freshCount} color="#3CB371" />
            <ChipStat label="Stale" count={staleCount} color="#C9973A" />
            <ChipStat label="Never fetched" count={neverCount} color="#4A4F5E" />
          </div>
        </div>

        <table style={S.table}>
          <thead>
            <tr>
              {['Currency', 'Rate vs USD', 'Last fetched', 'Age', 'Status'].map(h => (
                <th key={h} style={S.th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rates.map(r => (
              <tr key={r.currency_code} style={S.tr}>
                <td style={S.td}>
                  <span style={S.currCode}>{r.currency_code}</span>
                  <span style={S.muted}>
                    {r.symbol !== r.currency_code ? `${r.symbol}  ` : ''}{r.currency_name}
                  </span>
                </td>
                <td style={{ ...S.td, fontFamily: 'monospace', color: '#E8E8E8' }}>
                  {r.rate_vs_usd ? formatRate(r.rate_vs_usd) : <span style={S.muted}>-</span>}
                </td>
                <td style={S.td}>
                  {r.fetched_at
                    ? new Date(r.fetched_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
                    : <span style={S.muted}>-</span>}
                </td>
                <td style={S.td}>
                  {r.fetched_at ? timeAgo(r.fetched_at) : <span style={S.muted}>-</span>}
                </td>
                <td style={S.td}>
                  <span style={{ ...S.dot, background: STATUS_COLOR[r.status] }} />
                  <span style={{ color: STATUS_COLOR[r.status] }}>{humanize(r.status)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Alerts */}
      <div style={S.section}>
        <div style={{ marginBottom: 16 }}>
          <div style={S.sectionTitle}>Recent Alerts</div>
          <div style={S.sectionSub}>Last 20 failure events from the FX data collection pipeline.</div>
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
                  <td style={{ ...S.td, fontSize: 13, color: '#C9973A' }}>{humanize(a.type)}</td>
                  <td style={S.td}>
                    {typeof a.payload === 'object' && a.payload !== null ? (
                      <>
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
                      </>
                    ) : (
                      <span style={{ color: '#E05555', fontSize: 11 }}>{String(a.payload).slice(0, 120)}</span>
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
  section: {
    background: '#161C26',
    border: '1px solid #1E2733',
    borderRadius: 12,
    padding: 24,
    marginBottom: 20,
  },
  sectionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
    gap: 16,
    flexWrap: 'wrap',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: 600,
    color: '#6B7A90',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionSub: {
    fontSize: 12,
    color: '#4A4F5E',
    marginTop: 4,
  },
  chips: {
    display: 'flex',
    gap: 20,
    alignItems: 'center',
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
  currCode: {
    fontFamily: 'monospace',
    fontWeight: 600,
    color: '#E8E8E8',
    marginRight: 10,
  },
  badge: {
    padding: '3px 10px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  dot: {
    display: 'inline-block',
    width: 7,
    height: 7,
    borderRadius: '50%',
    marginRight: 6,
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
