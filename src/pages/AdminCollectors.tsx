import PageLoader from '../components/PageLoader'
import { useEffect, useState } from 'react'
import api from '../lib/api'
import { humanize } from '../lib/format'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const COLLECTORS_KEY  = 'sch_admin_collectors'
const COLLECTORS_TTL  = 2 * 60 * 1000
const BACKFILL_KEY    = 'sch_admin_backfill'
const BACKFILL_TTL    = 2 * 60 * 1000

interface Capability { data_type: string; symbol: string | null }
interface RecentCall {
  success: boolean
  items_requested: number
  items_returned: number
  error_message: string | null
  called_at: string
}
interface CallStats {
  calls_7d: number
  success_7d: number
  failed_7d: number
  last_called_at: string | null
  recent_calls: RecentCall[]
  failure_alerts_7d: number
}
interface QueueStage { pending?: number; in_progress?: number; done?: number; failed?: number }
interface SnapshotStats {
  total:       number
  pending:     number
  users:       number
  oldest_date: string | null
  newest_date: string | null
  last_run:    string | null
}
interface BackfillStats {
  total_eligible_assets:   number
  assets_with_history:     number
  assets_pending:          number
  total_price_points:      number
  total_corporate_actions: number
  total_aliases:           number
  oldest_price_date:       string | null
  newest_price_date:       string | null
  queue: { symbols?: QueueStage; splits?: QueueStage; prices?: QueueStage }
  snapshots: SnapshotStats
}

interface Collector {
  name: string
  base_url: string
  rate_limit_per_min: number
  is_active: boolean
  key_configured: boolean
  capabilities: Capability[]
  stats: CallStats
}

const DATA_TYPE_BG: Record<string, string> = {
  fx_rate:           '#0f1e28',
  equity_india:      '#0f200f',
  equity_us:         '#0a1f12',
  mutual_fund_india: '#1a0f2e',
  crypto:            '#1f1500',
}

const DATA_TYPE_COLOR: Record<string, string> = {
  fx_rate:           '#7EA8F8',
  equity_india:      '#3CB371',
  equity_us:         '#3CB371',
  mutual_fund_india: '#9B86BD',
  crypto:            '#C9973A',
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

function badge(variant: 'green' | 'red' | 'gold') {
  const colors = {
    green: { background: '#1a3326', color: '#3CB371' },
    red:   { background: '#3a1a1a', color: '#E05555' },
    gold:  { background: '#2a2010', color: '#C9973A' },
  }
  return { ...S.badge, ...colors[variant] }
}

function DataTypeTag({ type, symbol }: { type: string; symbol: string | null }) {
  return (
    <span style={{ ...S.dataTag, background: DATA_TYPE_BG[type] ?? '#1E2733', color: DATA_TYPE_COLOR[type] ?? '#8A9AB0' }}>
      {humanize(type)}{symbol ? ` · ${symbol}` : ''}
    </span>
  )
}

function CallDot({ call }: { call: RecentCall }) {
  const label = call.success
    ? `Success: ${new Date(call.called_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
    : `Failed: ${call.error_message?.slice(0, 120) ?? 'unknown error'}\n${new Date(call.called_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
  return (
    <span
      title={label}
      style={{
        display: 'inline-block',
        width: 10,
        height: 10,
        borderRadius: '50%',
        background: call.success ? '#3CB371' : '#E05555',
        flexShrink: 0,
        cursor: 'default',
      }}
    />
  )
}

export default function AdminCollectors() {
  const [collectors, setCollectors] = useState<Collector[]>(() =>
    readTTL<Collector[]>(COLLECTORS_KEY, COLLECTORS_TTL) ?? []
  )
  const [backfill, setBackfill] = useState<BackfillStats | null>(() =>
    readTTL<BackfillStats>(BACKFILL_KEY, BACKFILL_TTL)
  )
  const [loading, setLoading] = useState(() =>
    readTTL<Collector[]>(COLLECTORS_KEY, COLLECTORS_TTL) === null
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      api.get('/admin/collectors/overview'),
      api.get('/admin/collectors/backfill-stats'),
    ])
      .then(([overviewRes, backfillRes]) => {
        const list = overviewRes.data.collectors as Collector[]
        setCollectors(list)
        writeTTL(COLLECTORS_KEY, list)
        const stats = backfillRes.data as BackfillStats
        setBackfill(stats)
        writeTTL(BACKFILL_KEY, stats)
      })
      .catch(() => setError('Failed to load collector data'))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <PageLoader />
  if (error)   return <div style={S.empty}>{error}</div>

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <h1 style={S.heading}>Data Collectors</h1>
        <p style={S.subheading}>External market data sources registered in the system. Each collector declares what it provides and at what rate.</p>
      </div>

      {backfill && (
        <div style={{ ...S.card, marginBottom: 32, borderColor: '#2A2D1E' }}>
          <div style={S.cardTop}>
            <div>
              <div style={{ ...S.collectorName, color: '#C9973A' }}>historical-backfill</div>
              <div style={S.collectorUrl}>Yahoo Finance · NSE Announcements · mfapi.in · DeepSeek</div>
              <div style={S.collectorMeta}>Internal service - fills missing Friday prices and corporate actions for all API-mode assets</div>
            </div>
            <div style={S.badges}>
              <span style={badge(backfill.assets_pending === 0 ? 'green' : 'red')}>
                {backfill.assets_pending === 0 ? 'All caught up' : `${backfill.assets_pending} pending`}
              </span>
              <span style={{ ...S.badge, background: '#1a1f0f', color: '#C9973A' }}>Not triggered</span>
            </div>
          </div>

          <div style={S.divider} />

          <div style={S.body}>
            <div style={S.statsBlock}>

              <div style={S.statItem}>
                <div style={S.label}>Asset coverage</div>
                <div style={S.statValue}>
                  <span style={{ color: '#3CB371' }}>{backfill.assets_with_history}</span>
                  <span style={S.sep}>/</span>
                  <span style={S.muted}>{backfill.total_eligible_assets} eligible</span>
                </div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Price points</div>
                <div style={S.statValue}>{backfill.total_price_points.toLocaleString()}</div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Corporate actions</div>
                <div style={S.statValue}>{backfill.total_corporate_actions.toLocaleString()}</div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Symbol aliases</div>
                <div style={S.statValue}>{backfill.total_aliases.toLocaleString()}</div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Date range</div>
                <div style={S.statValue}>
                  {backfill.oldest_price_date
                    ? <span style={S.muted}>{backfill.oldest_price_date} - {backfill.newest_price_date}</span>
                    : <span style={S.muted}>No data yet</span>
                  }
                </div>
              </div>

            </div>

            {backfill.queue && Object.keys(backfill.queue).length > 0 && (
              <>
                <div style={S.divider} />
                <div style={S.statsBlock}>
                  {(['symbols', 'splits', 'prices'] as const).map(stage => {
                    const s = backfill.queue[stage] ?? {}
                    const pending    = s.pending ?? 0
                    const inProgress = s.in_progress ?? 0
                    const done       = s.done ?? 0
                    const failed     = s.failed ?? 0
                    return (
                      <div key={stage} style={S.statItem}>
                        <div style={S.label}>Queue: {stage}</div>
                        <div style={{ ...S.statValue, gap: 6 }}>
                          {inProgress > 0 && <span style={{ color: '#C9973A' }}>{inProgress} running</span>}
                          {pending > 0    && <span style={{ color: '#B0B8C8' }}>{pending} pending</span>}
                          {failed > 0     && <span style={{ color: '#E05555' }}>{failed} failed</span>}
                          {done > 0       && <span style={{ color: '#3CB371' }}>{done} done</span>}
                          {pending === 0 && inProgress === 0 && failed === 0 && done === 0 && <span style={S.muted}>-</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}

          </div>
        </div>
      )}

      {backfill?.snapshots && (
        <div style={{ ...S.card, marginBottom: 32, borderColor: '#1E2A2A' }}>
          <div style={S.cardTop}>
            <div>
              <div style={{ ...S.collectorName, color: '#7EA8F8' }}>snapshot-backfill</div>
              <div style={S.collectorUrl}>portfolio_snapshots · source = import</div>
              <div style={S.collectorMeta}>Saturday 1 AM UTC - generates historical portfolio snapshots for all past Fridays where prices and corporate actions are complete</div>
            </div>
            <div style={S.badges}>
              <span style={badge(backfill.snapshots.pending === 0 ? 'green' : 'gold')}>
                {backfill.snapshots.pending === 0 ? 'All caught up' : `${backfill.snapshots.pending.toLocaleString()} pending`}
              </span>
              <span style={{ ...S.badge, background: '#0f1a2a', color: '#7EA8F8' }}>Weekly · Saturday</span>
            </div>
          </div>

          <div style={S.divider} />

          <div style={S.body}>
            <div style={S.statsBlock}>

              <div style={S.statItem}>
                <div style={S.label}>Snapshots generated</div>
                <div style={S.statValue}>{backfill.snapshots.total.toLocaleString()}</div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Users covered</div>
                <div style={S.statValue}>{backfill.snapshots.users}</div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Pending</div>
                <div style={{ ...S.statValue, color: backfill.snapshots.pending > 0 ? '#C9973A' : '#3CB371' }}>
                  {backfill.snapshots.pending.toLocaleString()}
                </div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Date range</div>
                <div style={S.statValue}>
                  {backfill.snapshots.oldest_date
                    ? <span style={S.muted}>{backfill.snapshots.oldest_date} - {backfill.snapshots.newest_date}</span>
                    : <span style={S.muted}>No snapshots yet</span>
                  }
                </div>
              </div>

              <div style={S.statItem}>
                <div style={S.label}>Last run</div>
                <div style={S.statValue}>
                  {backfill.snapshots.last_run
                    ? <span style={S.muted}>{new Date(backfill.snapshots.last_run).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    : <span style={S.muted}>Never</span>
                  }
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      <div style={S.list}>
        {collectors.map(c => {
          const delaySec = Math.ceil(60 / c.rate_limit_per_min * 10) / 10
          const { stats } = c
          const hasHistory = stats.calls_7d > 0

          return (
            <div key={c.name} style={S.card}>

              {/* Header row */}
              <div style={S.cardTop}>
                <div>
                  <div style={S.collectorName}>{humanize(c.name)}</div>
                  <div style={S.collectorUrl}>{c.base_url}</div>
                  <div style={S.collectorMeta}>
                    {c.rate_limit_per_min} calls/min &nbsp;&middot;&nbsp; {delaySec}s between calls &nbsp;&middot;&nbsp; 24h cache TTL
                  </div>
                </div>
                <div style={S.badges}>
                  <span style={badge(c.is_active ? 'green' : 'red')}>
                    {c.is_active ? 'Active' : 'Inactive'}
                  </span>
                  <span style={badge(c.key_configured ? 'green' : 'red')}>
                    {c.key_configured ? 'Key configured' : 'No API key'}
                  </span>
                </div>
              </div>

              <div style={S.divider} />

              {/* Capabilities + stats row */}
              <div style={S.body}>

                {/* Active routing */}
                <div style={S.capBlock}>
                  <div style={S.label}>Active routing</div>
                  <div style={S.capTags}>
                    {c.capabilities.length === 0
                      ? <span style={S.muted}>No active routes</span>
                      : c.capabilities.map((cap, i) => (
                          <DataTypeTag key={i} type={cap.data_type} symbol={cap.symbol} />
                        ))
                    }
                  </div>
                </div>

                {/* Stats */}
                <div style={S.statsBlock}>

                  {/* Last call */}
                  <div style={S.statItem}>
                    <div style={S.label}>Last call</div>
                    <div style={S.statValue}>
                      {stats.last_called_at ? timeAgo(stats.last_called_at) : <span style={S.muted}>Never</span>}
                    </div>
                  </div>

                  {/* 7-day performance */}
                  <div style={S.statItem}>
                    <div style={S.label}>Last 7 days</div>
                    {hasHistory ? (
                      <div style={S.statValue}>
                        <span style={{ color: '#3CB371' }}>{stats.success_7d} ok</span>
                        <span style={S.sep}>/</span>
                        <span style={{ color: stats.failed_7d > 0 ? '#E05555' : '#4A4F5E' }}>{stats.failed_7d} failed</span>
                        <span style={S.sep}>·</span>
                        <span style={S.muted}>{stats.calls_7d} total</span>
                      </div>
                    ) : (
                      <div style={S.muted}>No calls yet</div>
                    )}
                  </div>

                  {/* Recent call dots */}
                  <div style={S.statItem}>
                    <div style={S.label}>Recent calls</div>
                    {stats.recent_calls.length > 0 ? (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                        {stats.recent_calls.map((rc, i) => (
                          <CallDot key={i} call={rc} />
                        ))}
                        <span style={{ ...S.muted, marginLeft: 4 }}>oldest → latest</span>
                      </div>
                    ) : (
                      <div style={S.muted}>No history</div>
                    )}
                  </div>

                  {/* Failure alerts */}
                  <div style={S.statItem}>
                    <div style={S.label}>Failure alerts (7d)</div>
                    <div style={S.statValue}>
                      {stats.failure_alerts_7d > 0 ? (
                        <span style={{ color: '#C9973A' }}>{stats.failure_alerts_7d} sent to admin</span>
                      ) : (
                        <span style={{ color: '#3CB371' }}>None</span>
                      )}
                    </div>
                  </div>

                </div>
              </div>

            </div>
          )
        })}

        {collectors.length === 0 && (
          <div style={S.muted}>No collectors registered.</div>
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
  collectorName: {
    fontFamily: 'monospace',
    fontSize: 15,
    fontWeight: 600,
    color: '#C9973A',
    marginBottom: 4,
  },
  collectorUrl: {
    fontSize: 11,
    color: '#4A4F5E',
    fontFamily: 'monospace',
    marginBottom: 6,
  },
  collectorMeta: {
    fontSize: 12,
    color: '#4A4F5E',
  },
  badges: {
    display: 'flex',
    gap: 8,
    flexShrink: 0,
  },
  badge: {
    padding: '3px 10px',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  divider: {
    borderTop: '1px solid #1E2733',
    marginBottom: 20,
  },
  body: {
    display: 'flex',
    gap: 40,
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  capBlock: {
    minWidth: 240,
    flex: 1,
  },
  capTags: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  dataTag: {
    fontSize: 11,
    color: '#8A9AB0',
    padding: '3px 10px',
    borderRadius: 20,
    fontFamily: 'monospace',
    border: '1px solid #1E2733',
  },
  statsBlock: {
    display: 'flex',
    gap: 32,
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    flex: 2,
  },
  statItem: {
    minWidth: 120,
  },
  label: {
    fontSize: 11,
    color: '#4A4F5E',
    fontWeight: 500,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  statValue: {
    fontSize: 13,
    color: '#B0B8C8',
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  sep: {
    color: '#2A3040',
    margin: '0 2px',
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
