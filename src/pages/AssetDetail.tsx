import PageLoader from '../components/PageLoader'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import ReactApexChart from 'react-apexcharts'
import type { ApexOptions } from 'apexcharts'
import api from '../lib/api'
import { humanize, fmtMajor, fmtDisplayDate } from '../lib/format'

const CATEGORY_LABEL: Record<string, string> = {
  equity_india: 'Equity India',
  mutual_fund_india: 'Mutual Funds India',
  equity_us: 'Equity US',
  crypto: 'Crypto',
  bank_balance: 'Bank Balances',
}


function fmtCurrency(val: number, currency: string, dec: number): string {
  const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : currency + ' '
  return `${symbol}${val.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: dec > 0 ? 2 : 0 })}`
}

function pnlColor(v: number): string { return v > 0 ? '#3CB371' : v < 0 ? '#E05555' : '#6B7A90' }
function pnlSign(v: number): string  { return v > 0 ? '+' : '' }

interface HistoryPoint {
  snapshot_date: string
  value_minor: string
  xirr: number | null
  quantity: string
  currency: string
  asset_name: string
  asset_category: string
}

interface CategoryHistoryPoint {
  snapshot_date: string
  category_xirr: string | null
}

interface AssetInfo {
  asset_name: string
  asset_category: string
  currency: string
}

interface Lot {
  id: string
  holding_id: string
  asset_id: string
  transaction_type: 'buy' | 'sell'
  quantity: string
  remaining_quantity: string | null
  price_per_unit: string
  cost_basis_minor: string | null
  transaction_date: string
  notes: string | null
  created_at: string
  owner_name?: string
}

export default function AssetDetail() {
  const { assetId } = useParams<{ assetId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const isFamily = searchParams.get('family') === 'true'
  const forUserId = searchParams.get('forUserId') ?? undefined

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [asset, setAsset] = useState<AssetInfo | null>(null)
  const [history, setHistory] = useState<HistoryPoint[]>([])
  const [categoryHistory, setCategoryHistory] = useState<CategoryHistoryPoint[]>([])
  const [baseCurrency, setBaseCurrency] = useState('INR')
  const [fxRates, setFxRates] = useState<Record<string, number>>({})
  const [currencyDecimals, setCurrencyDecimals] = useState<Record<string, number>>({})
  const [lots, setLots] = useState<Lot[]>([])

  useEffect(() => {
    if (!assetId) return
    const qs = isFamily ? '?family=true' : forUserId ? `?forUserId=${forUserId}` : ''
    Promise.all([
      api.get(`/portfolio/asset/${assetId}/history${qs}`),
      api.get(`/holdings/lots/asset/${assetId}${qs}`),
    ]).then(([histRes, lotsRes]) => {
      const d = histRes.data
      setAsset(d.asset)
      setHistory(d.history)
      setCategoryHistory(d.categoryHistory)
      setBaseCurrency(d.base_currency)
      setFxRates(d.fx_rates)
      setCurrencyDecimals(d.currency_decimals)
      setLots(lotsRes.data.lots)
    }).catch(() => setError('Failed to load asset detail'))
    .finally(() => setLoading(false))
  }, [assetId, isFamily, forUserId])

  const assetDec = useMemo(() => {
    if (!asset) return 2
    return currencyDecimals[asset.currency] ?? 2
  }, [asset, currencyDecimals])

  const baseDec = useMemo(() => currencyDecimals[baseCurrency] ?? 2, [currencyDecimals, baseCurrency])

  const fxRate = useMemo(() => {
    if (!asset) return 1
    if (asset.currency === baseCurrency) return 1
    return fxRates[asset.currency] ?? 1
  }, [asset, fxRates, baseCurrency])

  const valueSeries = useMemo(() => [{
    name: 'Value',
    data: history.map(h => {
      const v = parseFloat(h.value_minor) / (10 ** assetDec) * fxRate
      return { x: new Date(h.snapshot_date).getTime(), y: v > 0 ? parseFloat(v.toFixed(baseDec)) : null as number | null }
    }),
  }], [history, assetDec, fxRate, baseDec])

  const valueOptions = useMemo((): ApexOptions => ({
    chart: {
      type: 'area',
      background: 'transparent',
      toolbar: { show: false },
      fontFamily: 'Inter, sans-serif',
      animations: { enabled: false },
    },
    theme: { mode: 'dark' },
    dataLabels: { enabled: false },
    stroke: { curve: 'smooth', width: 2 },
    fill: {
      type: 'gradient',
      gradient: { shadeIntensity: 0.4, opacityFrom: 0.5, opacityTo: 0.05, stops: [0, 100] },
    },
    colors: ['#C9973A'],
    xaxis: {
      type: 'datetime',
      labels: { style: { colors: '#4A5568', fontSize: '11px' } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      logarithmic: true,
      logBase: 10,
      labels: {
        style: { colors: '#4A5568', fontSize: '11px' },
        formatter: (val: number) => fmtCurrency(val, baseCurrency, baseDec),
      },
    },
    grid: { borderColor: '#1E2836', strokeDashArray: 4 },
    tooltip: {
      theme: 'dark',
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number) => fmtCurrency(val, baseCurrency, baseDec) },
    },
  }), [baseCurrency, baseDec])

  const xirrSeries = useMemo(() => {
    const catMap = new Map(categoryHistory.map(c => [c.snapshot_date, c.category_xirr]))
    return [
      {
        name: 'Asset XIRR',
        data: history
          .filter(h => h.xirr !== null)
          .map(h => ({ x: new Date(h.snapshot_date).getTime(), y: parseFloat(((h.xirr ?? 0) * 100).toFixed(2)) })),
      },
      {
        name: `${CATEGORY_LABEL[asset?.asset_category ?? ''] ?? (asset?.asset_category ? humanize(asset.asset_category) : 'Category')} XIRR`,
        data: [...catMap.entries()]
          .filter(([, v]) => v !== null)
          .map(([date, xirr]) => ({ x: new Date(date).getTime(), y: parseFloat((parseFloat(xirr!) * 100).toFixed(2)) }))
          .sort((a, b) => a.x - b.x),
      },
    ]
  }, [history, categoryHistory, asset])

  const xirrOptions = useMemo((): ApexOptions => ({
    chart: {
      type: 'line',
      background: 'transparent',
      toolbar: { show: false },
      fontFamily: 'Inter, sans-serif',
      animations: { enabled: false },
    },
    theme: { mode: 'dark' },
    dataLabels: { enabled: false },
    stroke: { curve: 'smooth', width: [2, 2], dashArray: [0, 6] },
    colors: ['#C9973A', '#7EA8F8'],
    xaxis: {
      type: 'datetime',
      labels: { style: { colors: '#4A5568', fontSize: '11px' } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: '#4A5568', fontSize: '11px' },
        formatter: (val: number) => `${val.toFixed(1)}%`,
      },
    },
    grid: { borderColor: '#1E2836', strokeDashArray: 4 },
    tooltip: {
      theme: 'dark',
      shared: true,
      intersect: false,
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number) => `${val.toFixed(2)}%` },
    },
    legend: {
      show: true,
      labels: { colors: '#A0AABA' },
      position: 'bottom',
    },
  }), [])

  const latest = history.length > 0 ? history[history.length - 1] : null
  const latestValue = latest ? parseFloat(latest.value_minor) / (10 ** assetDec) * fxRate : null
  const latestXirr = latest?.xirr ?? null
  const latestQty = latest ? parseFloat(latest.quantity) : null

  const showOwnersCol = isFamily && lots.some(l => l.owner_name)
  const hasXirr = history.some(h => h.xirr !== null)

  if (loading) return <PageLoader />
  if (error)   return <div style={{ padding: 32, color: '#E05555' }}>{error}</div>

  const contextLabel = isFamily ? 'Family' : forUserId ? 'Member' : 'Me'
  const catLabel = asset ? (CATEGORY_LABEL[asset.asset_category] ?? humanize(asset.asset_category)) : ''

  return (
    <div style={{ padding: '16px 16px 80px', maxWidth: 960, margin: '0 auto' }}>
      <button
        onClick={() => navigate('/holdings')}
        style={{ background: 'none', border: 'none', color: '#6B7A90', cursor: 'pointer', fontSize: 13, padding: '0 0 16px', display: 'flex', alignItems: 'center', gap: 6 }}
      >
        &larr; Holdings
      </button>

      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: '#E8E8E8', margin: 0 }}>
            {asset?.asset_name ?? 'Asset'}
          </h1>
          <span style={S.badge}>{catLabel}</span>
          <span style={{ ...S.badge, color: '#6B7A90', background: '#161C26' }}>{contextLabel}</span>
        </div>
        <div style={{ fontSize: 12, color: '#4A4F5E', marginTop: 6 }}>
          {asset?.currency} &middot; {history.length} weekly snapshots
        </div>
      </div>

      {latest && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
          {latestValue !== null && (
            <div style={S.statCard}>
              <div style={S.statLabel}>Current Value</div>
              <div style={S.statValue}>{baseCurrency} {fmtMajor(latestValue, baseDec)}</div>
              <div style={S.statSub}>latest snapshot</div>
            </div>
          )}
          {latestXirr !== null && (
            <div style={{ ...S.statCard, borderLeft: `2px solid ${pnlColor(latestXirr)}30` }}>
              <div style={S.statLabel}>XIRR</div>
              <div style={{ ...S.statValue, color: pnlColor(latestXirr) }}>
                {pnlSign(latestXirr)}{(Math.abs(latestXirr) * 100).toFixed(1)}%
              </div>
              <div style={S.statSub}>annualized</div>
            </div>
          )}
          {latestQty !== null && latestQty > 0 && (
            <div style={S.statCard}>
              <div style={S.statLabel}>Qty Held</div>
              <div style={S.statValue}>{latestQty % 1 === 0 ? latestQty.toLocaleString('en-IN') : latestQty.toFixed(4)}</div>
              <div style={S.statSub}>units</div>
            </div>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div style={S.card}>
          <div style={S.cardTitle}>Value Trend ({baseCurrency})</div>
          <ReactApexChart type="area" series={valueSeries} options={valueOptions} height={220} />
        </div>
      )}

      {hasXirr && (
        <div style={S.card}>
          <div style={S.cardTitle}>XIRR vs Category (%)</div>
          <ReactApexChart type="line" series={xirrSeries} options={xirrOptions} height={220} />
        </div>
      )}

      {lots.length > 0 && (
        <div style={S.card}>
          <div style={S.cardTitle}>Transactions ({lots.length})</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ ...S.th, textAlign: 'left' }}>Date</th>
                  {showOwnersCol && <th style={{ ...S.th, textAlign: 'left' }}>Owner</th>}
                  <th style={{ ...S.th, textAlign: 'left' }}>Type</th>
                  <th style={{ ...S.th, textAlign: 'right' }}>Qty</th>
                  <th style={{ ...S.th, textAlign: 'right' }}>Remaining</th>
                  <th style={{ ...S.th, textAlign: 'right' }}>Price / Unit</th>
                  <th style={{ ...S.th, textAlign: 'right' }}>Realized P&L</th>
                  <th style={{ ...S.th, textAlign: 'left' }}>Notes</th>
                </tr>
              </thead>
              <tbody>
                {lots.map(l => {
                  let realizedPnl: number | null = null
                  if (l.transaction_type === 'sell' && l.cost_basis_minor !== null) {
                    const divisor = 10 ** assetDec
                    const proceeds = parseFloat(l.quantity) * parseFloat(l.price_per_unit)
                    realizedPnl = (proceeds - parseFloat(l.cost_basis_minor)) / divisor
                  }
                  const typeColor = l.transaction_type === 'buy' ? '#3CB371' : '#E05555'
                  return (
                    <tr key={l.id} style={{ borderBottom: '1px solid #1A2030' }}>
                      <td style={{ ...S.td, color: '#6B7A90', whiteSpace: 'nowrap' }}>{fmtDisplayDate(l.transaction_date)}</td>
                      {showOwnersCol && <td style={{ ...S.td, color: '#A0AABA' }}>{l.owner_name ?? '-'}</td>}
                      <td style={S.td}>
                        <span style={{ color: typeColor, fontWeight: 600, fontSize: 11, background: `${typeColor}18`, padding: '2px 8px', borderRadius: 20 }}>
                          {l.transaction_type.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ ...S.td, textAlign: 'right', fontFamily: 'monospace' }}>
                        {parseFloat(l.quantity).toLocaleString('en-IN', { maximumFractionDigits: 4 })}
                      </td>
                      <td style={{ ...S.td, textAlign: 'right', fontFamily: 'monospace', color: '#B0B8C8' }}>
                        {l.transaction_type === 'buy' && l.remaining_quantity !== null
                          ? parseFloat(l.remaining_quantity).toLocaleString('en-IN', { maximumFractionDigits: 4 })
                          : <span style={{ color: '#2A3444' }}>-</span>}
                      </td>
                      <td style={{ ...S.td, textAlign: 'right', fontFamily: 'monospace', color: '#E8E8E8' }}>
                        {asset?.currency} {fmtMajor(parseFloat(l.price_per_unit) / (10 ** assetDec), assetDec)}
                      </td>
                      <td style={{ ...S.td, textAlign: 'right', fontFamily: 'monospace' }}>
                        {realizedPnl !== null
                          ? <span style={{ color: pnlColor(realizedPnl), fontWeight: 500 }}>
                              {pnlSign(realizedPnl)}{asset?.currency} {fmtMajor(Math.abs(realizedPnl), assetDec)}
                            </span>
                          : <span style={{ color: '#2A3444' }}>-</span>}
                      </td>
                      <td style={{ ...S.td, color: '#4A4F5E' }}>{l.notes ?? '-'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {lots.length === 0 && history.length === 0 && (
        <div style={{ padding: 40, textAlign: 'center', color: '#2A3444', fontSize: 14 }}>No data found for this asset.</div>
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  badge: {
    fontSize: 11,
    color: '#4A4F5E',
    background: '#1E2733',
    border: '1px solid #2A3444',
    borderRadius: 20,
    padding: '2px 10px',
  },
  statCard: {
    background: '#161C26',
    border: '1px solid #1E2836',
    borderRadius: 10,
    padding: '12px 16px',
    minWidth: 120,
    flex: '1 0 120px',
  },
  statLabel: { fontSize: 11, color: '#4A5568', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 },
  statValue: { fontSize: 20, fontWeight: 700, color: '#E8E8E8', letterSpacing: '-0.5px', fontFamily: 'monospace' },
  statSub: { fontSize: 11, color: '#4A4F5E', marginTop: 2 },
  card: {
    background: '#161C26',
    border: '1px solid #1E2836',
    borderRadius: 12,
    padding: '16px 12px 8px',
    marginBottom: 16,
  },
  cardTitle: { fontSize: 14, fontWeight: 600, color: '#A0AABA', marginBottom: 10, paddingLeft: 8 },
  th: {
    padding: '8px 10px',
    color: '#C9973A',
    fontWeight: 600,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    borderBottom: '1px solid #1E2836',
    whiteSpace: 'nowrap',
    background: '#111820',
  },
  td: { padding: '7px 10px', color: '#A0AABA', fontSize: 12 },
}
