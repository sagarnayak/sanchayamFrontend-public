import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import PageLoader from '../components/PageLoader'
import api from '../lib/api'
import { humanize } from '../lib/format'

interface AssetOption {
  id: string
  name: string
  symbol: string
}

interface HistoryRow {
  event_date: string
  asset_id: string
  asset_name: string
  asset_symbol: string
  row_type: 'price' | 'event' | 'alias'
  price: string | null
  action_type: string | null
  ratio_from: string | null
  ratio_to: string | null
  notes: string | null
}

const ACTION_COLORS: Record<string, { bg: string; color: string }> = {
  split:          { bg: '#1a2a3a', color: '#7EA8F8' },
  bonus:          { bg: '#1a3326', color: '#3CB371' },
  merger:         { bg: '#2a1a3a', color: '#B88AE8' },
  delisting:      { bg: '#3a1a1a', color: '#E05555' },
  symbol_change:  { bg: '#2a2010', color: '#C9973A' },
}

function actionLabel(row: HistoryRow): string {
  if (!row.action_type) return ''
  if (row.action_type === 'split' || row.action_type === 'bonus') {
    const from = row.ratio_from ?? '?'
    const to   = row.ratio_to   ?? '?'
    return `${humanize(row.action_type)} ${from}:${to}`
  }
  return humanize(row.action_type)
}

function actionStyle(type: string): React.CSSProperties {
  const c = ACTION_COLORS[type] ?? { bg: '#1E2733', color: '#6B7A90' }
  return { ...S.badge, background: c.bg, color: c.color }
}

export default function AdminPricesHistory() {
  const { dataType } = useParams<{ dataType: string }>()
  const navigate = useNavigate()

  const [assets, setAssets]         = useState<AssetOption[]>([])
  const [rows, setRows]             = useState<HistoryRow[]>([])
  const [total, setTotal]           = useState(0)
  const [page, setPage]             = useState(1)
  const [hasMore, setHasMore]       = useState(true)
  const [loading, setLoading]       = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError]           = useState<string | null>(null)

  const [assetId, setAssetId]   = useState('')
  const [from, setFrom]         = useState('')
  const [to, setTo]             = useState('')

  // refs to avoid stale closure in IntersectionObserver
  const pageRef      = useRef(page)
  const hasMoreRef   = useRef(hasMore)
  const loadingRef   = useRef(false)
  pageRef.current    = page
  hasMoreRef.current = hasMore

  const LIMIT = 50

  const fetchPage = useCallback(async (pg: number, replace: boolean) => {
    if (loadingRef.current) return
    loadingRef.current = true
    if (replace) setLoading(true)
    else setLoadingMore(true)

    try {
      const params = new URLSearchParams({ page: String(pg), limit: String(LIMIT) })
      if (assetId) params.set('asset_id', assetId)
      if (from)    params.set('from', from)
      if (to)      params.set('to', to)

      const r = await api.get(`/admin/prices/history/${dataType}?${params}`)
      const newRows   = r.data.rows   as HistoryRow[]
      const newTotal  = r.data.total  as number
      const newAssets = r.data.assets as AssetOption[]

      if (replace) {
        setAssets(newAssets)
        setRows(newRows)
      } else {
        setRows(prev => [...prev, ...newRows])
      }
      setTotal(newTotal)
      setHasMore(pg * LIMIT < newTotal)
      setPage(pg)
    } catch {
      setError('Failed to load history')
    } finally {
      loadingRef.current = false
      setLoading(false)
      setLoadingMore(false)
    }
  }, [dataType, assetId, from, to])

  // initial load and filter changes
  useEffect(() => {
    setRows([])
    setPage(1)
    setHasMore(true)
    fetchPage(1, true)
  }, [fetchPage])

  // infinite scroll sentinel
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const obs = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMoreRef.current && !loadingRef.current) {
        fetchPage(pageRef.current + 1, false)
      }
    }, { rootMargin: '200px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [fetchPage])

  if (loading) return <PageLoader />
  if (error)   return <div style={S.empty}>{error}</div>

  return (
    <div style={S.page}>
      <div style={S.topBar}>
        <button style={S.back} onClick={() => navigate('/admin/prices')}>← Prices</button>
        <div>
          <h1 style={S.heading}>{humanize(dataType ?? '')} - Price History</h1>
          <p style={S.sub}>{total.toLocaleString()} records total</p>
        </div>
      </div>

      {/* Filters */}
      <div style={S.filters}>
        <select
          style={S.select}
          value={assetId}
          onChange={e => setAssetId(e.target.value)}
        >
          <option value=''>All assets</option>
          {assets.map(a => (
            <option key={a.id} value={a.id}>{a.name} ({a.symbol})</option>
          ))}
        </select>
        <input
          style={S.input}
          type='date'
          value={from}
          onChange={e => setFrom(e.target.value)}
          placeholder='From'
        />
        <input
          style={S.input}
          type='date'
          value={to}
          onChange={e => setTo(e.target.value)}
          placeholder='To'
        />
        {(assetId || from || to) && (
          <button style={S.clearBtn} onClick={() => { setAssetId(''); setFrom(''); setTo('') }}>
            Clear
          </button>
        )}
      </div>

      {/* Table */}
      <div style={S.tableWrap}>
        <table style={S.table}>
          <thead>
            <tr>
              {['Date', 'Asset', 'Symbol', 'Price', 'Event', 'Notes'].map(h => (
                <th key={h} style={S.th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const isEvent = row.row_type !== 'price'
              return (
                <tr key={i} style={{ ...S.tr, background: isEvent ? '#12171F' : 'transparent' }}>
                  <td style={{ ...S.td, fontFamily: 'monospace', color: '#B0B8C8', whiteSpace: 'nowrap' }}>
                    {row.event_date}
                  </td>
                  <td style={{ ...S.td, color: '#E8E8E8' }}>{row.asset_name}</td>
                  <td style={{ ...S.td, fontFamily: 'monospace', color: '#C9973A' }}>{row.asset_symbol}</td>
                  <td style={{ ...S.td, fontFamily: 'monospace', color: row.price ? '#E8E8E8' : '#2E3640' }}>
                    {row.price ?? '-'}
                  </td>
                  <td style={S.td}>
                    {row.action_type && (
                      <span style={actionStyle(row.action_type)}>
                        {actionLabel(row)}
                      </span>
                    )}
                  </td>
                  <td style={{ ...S.td, color: '#6B7A90', fontSize: 12, maxWidth: 320 }}>
                    {row.notes ?? ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {loadingMore && (
        <div style={S.loadingMore}>Loading more...</div>
      )}

      {!hasMore && rows.length > 0 && (
        <div style={S.loadingMore}>All {total.toLocaleString()} records loaded.</div>
      )}

      {rows.length === 0 && !loading && (
        <div style={S.empty}>No records found for the selected filters.</div>
      )}

      <div ref={sentinelRef} style={{ height: 1 }} />
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page:       { padding: '32px 40px', width: '100%', boxSizing: 'border-box' },
  topBar:     { display: 'flex', alignItems: 'flex-start', gap: 20, marginBottom: 24 },
  back:       { background: 'none', border: '1px solid #1E2733', color: '#6B7A90', borderRadius: 8, padding: '6px 14px', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap', marginTop: 4 },
  heading:    { fontSize: 22, fontWeight: 600, color: '#E8E8E8', margin: 0 },
  sub:        { fontSize: 13, color: '#4A4F5E', margin: '4px 0 0' },

  filters:    { display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 20, background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, padding: '16px 20px' },
  select:     { background: '#0D1117', border: '1px solid #1E2733', color: '#E8E8E8', borderRadius: 8, padding: '8px 12px', fontSize: 13, minWidth: 220, cursor: 'pointer' },
  input:      { background: '#0D1117', border: '1px solid #1E2733', color: '#E8E8E8', borderRadius: 8, padding: '8px 12px', fontSize: 13, width: 150, colorScheme: 'dark' },
  clearBtn:   { background: 'none', border: '1px solid #2E3640', color: '#6B7A90', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', fontSize: 13 },

  tableWrap:  { background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, overflow: 'hidden' },
  table:      { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:         { textAlign: 'left', color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '10px 14px', borderBottom: '1px solid #1E2733', whiteSpace: 'nowrap', background: '#161C26' },
  tr:         { borderBottom: '1px solid #111820' },
  td:         { padding: '9px 14px', color: '#B0B8C8', verticalAlign: 'middle' },

  badge:      { padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap' },
  loadingMore:{ textAlign: 'center', color: '#4A4F5E', fontSize: 13, padding: '20px 0' },
  empty:      { padding: 40, color: '#4A4F5E', fontSize: 13, textAlign: 'center' },
}
