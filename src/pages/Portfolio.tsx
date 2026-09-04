import { useEffect, useRef, useState, useMemo, useTransition } from 'react'
import ReactApexChart from 'react-apexcharts'
import type { ApexOptions } from 'apexcharts'
import api from '../lib/api'
import { humanize, fmtMajor } from '../lib/format'
import {
  readPortfolioCache, writePortfolioCache,
  readLiveSummaryCache, writeLiveSummaryCache,
  readFamilyPortfolioCache, writeFamilyPortfolioCache,
  readFamilyLiveSummaryCache, writeFamilyLiveSummaryCache,
  readTTL, writeTTL,
} from '../lib/holdingsCache'
import { computeReturn, trimLotsToCurrentPosition, netQtyHeld } from '../lib/finance'

// ---- Types ----

interface SnapshotEntry {
  id: string
  holding_id: string
  asset_id: string
  asset_name: string
  asset_category: string
  currency: string
  quantity: string
  price_per_unit_minor: string
  value_minor: string
  xirr: number | null
}

interface Snapshot {
  id: string
  snapshot_date: string
  source: string
  portfolio_xirr: number | null
  entries: SnapshotEntry[]
}

interface PortfolioData {
  snapshots: Snapshot[]
  base_currency: string
  fx_rates: Record<string, number>
  currency_decimals: Record<string, number>
}

type CatSummary = {
  currency: string
  decimals: number
  invested: number
  currentValue: number
  pnl: number
  realizedPnl: number | null
  hasValue: boolean
  cashFlows: Array<{ amount: number; date: Date }>
  portfolioXirr: number | null
}

interface LiveSummary {
  summaryByCategory: Record<string, CatSummary>
  aggregate: {
    invested: number
    currentValue: number
    pnl: number
    realizedPnl: number | null
    hasValue: boolean
    overallXirr: number | null
  }
  baseCurrency: string
  fxRates: Record<string, number>
}

const CATEGORY_ORDER = ['equity_india', 'mutual_fund_india', 'equity_us', 'crypto', 'bank_balance']
const CATEGORY_LABEL: Record<string, string> = {
  equity_india:       'Equity India',
  mutual_fund_india:  'Mutual Funds India',
  equity_us:          'Equity US',
  crypto:             'Crypto',
  bank_balance:       'Bank Balances',
}

type Range = '1M' | '3M' | '6M' | '1Y' | '5Y' | '10Y' | 'MAX'
const RANGES: Range[] = ['1M', '3M', '6M', '1Y', '5Y', '10Y', 'MAX']

type TableData = { columns: string[]; rows: (string | null)[][] }
type ChartSeries = { name: string; data: { x: number; y: number | null }[] }

// ---- Helpers ----

const CATEGORY_COLORS: Record<string, string> = {
  equity_india:       '#C9973A',
  equity_us:          '#7EA8F8',
  crypto:             '#E07840',
  mutual_fund_india:  '#3CB371',
  other:              '#9B86BD',
}

const XIRR_COLORS = ['#C9973A', '#7EA8F8', '#3CB371', '#E07840', '#9B86BD', '#E05555', '#A0AABA']

function entryValueMajor(
  entry: SnapshotEntry,
  fxRates: Record<string, number>,
  currencyDecimals: Record<string, number>,
  baseCurrency: string
): number {
  const dec = currencyDecimals[entry.currency] ?? 2
  const divisor = 10 ** dec
  const major = parseFloat(entry.value_minor) / divisor
  if (entry.currency === baseCurrency) return major
  return major * (fxRates[entry.currency] ?? 1)
}

function snapshotTotal(
  snap: Snapshot,
  fxRates: Record<string, number>,
  currencyDecimals: Record<string, number>,
  baseCurrency: string
): number {
  return snap.entries.reduce((sum, e) => sum + entryValueMajor(e, fxRates, currencyDecimals, baseCurrency), 0)
}

function computeEMA(points: { x: number; y: number }[], period: number): { x: number; y: number }[] {
  if (points.length === 0) return []
  const k = 2 / (period + 1)
  let ema = points[0].y
  return points.map((p, i) => {
    if (i > 0) ema = p.y * k + ema * (1 - k)
    return { x: p.x, y: parseFloat(ema.toFixed(2)) }
  })
}

function filterByRange(snapshots: Snapshot[], range: Range): Snapshot[] {
  if (range === 'MAX' || snapshots.length === 0) return snapshots
  const days: Record<Range, number> = { '1M': 30, '3M': 90, '6M': 180, '1Y': 365, '5Y': 1825, '10Y': 3650, 'MAX': 0 }
  // Anchor to the most recent snapshot, not today - so ranges work on historical-only portfolios
  const anchor = new Date(snapshots[snapshots.length - 1].snapshot_date).getTime()
  const cutoff = new Date(anchor - days[range] * 86_400_000)
  return snapshots.filter(s => new Date(s.snapshot_date) >= cutoff)
}

function fmtAxis(val: number, baseCurrency: string): string {
  if (baseCurrency === 'INR') {
    if (val >= 1e7) return `${(val / 1e7).toFixed(1)}Cr`
    if (val >= 1e5) return `${(val / 1e5).toFixed(1)}L`
    if (val >= 1e3) return `${(val / 1e3).toFixed(0)}K`
    return val.toFixed(0)
  }
  if (val >= 1e9) return `${(val / 1e9).toFixed(1)}B`
  if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M`
  if (val >= 1e3) return `${(val / 1e3).toFixed(0)}K`
  return val.toFixed(0)
}

function fmtCurrency(val: number, baseCurrency: string, dec: number): string {
  const symbol = baseCurrency === 'INR' ? '₹' : baseCurrency === 'USD' ? '$' : baseCurrency
  return `${symbol}${val.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: dec > 0 ? 2 : 0 })}`
}

function fmtDate(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })
}

function pnlColor(v: number): string { return v > 0 ? '#3CB371' : v < 0 ? '#E05555' : '#6B7A90' }
function pnlSign(v: number): string  { return v > 0 ? '+' : '' }


// ---- Number to words ----

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function twoDigitWords(n: number): string {
  if (n === 0) return ''
  if (n < 20) return ONES[n]
  return TENS[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ONES[n % 10] : '')
}

function threeDigitWords(n: number): string {
  if (n === 0) return ''
  if (n < 100) return twoDigitWords(n)
  const h = Math.floor(n / 100)
  const rem = n % 100
  return ONES[h] + ' hundred' + (rem !== 0 ? ' ' + twoDigitWords(rem) : '')
}

function numToWords(amount: number, currency: string): string {
  const n = Math.floor(Math.abs(amount))
  if (n === 0) return 'zero'

  const parts: string[] = []

  if (currency === 'INR') {
    // Indian system: crore / lakh / thousand / remainder
    const crore    = Math.floor(n / 10_000_000)
    const lakh     = Math.floor((n % 10_000_000) / 100_000)
    const thousand = Math.floor((n % 100_000) / 1_000)
    const rest     = n % 1_000
    if (crore    > 0) parts.push(threeDigitWords(crore)    + ' crore')
    if (lakh     > 0) parts.push(twoDigitWords(lakh)       + ' lakh')
    if (thousand > 0) parts.push(twoDigitWords(thousand)   + ' thousand')
    if (rest     > 0) parts.push(threeDigitWords(rest))
  } else {
    // Standard system: billion / million / thousand / remainder
    const billion  = Math.floor(n / 1_000_000_000)
    const million  = Math.floor((n % 1_000_000_000) / 1_000_000)
    const thousand = Math.floor((n % 1_000_000) / 1_000)
    const rest     = n % 1_000
    if (billion  > 0) parts.push(threeDigitWords(billion)  + ' billion')
    if (million  > 0) parts.push(threeDigitWords(million)  + ' million')
    if (thousand > 0) parts.push(threeDigitWords(thousand) + ' thousand')
    if (rest     > 0) parts.push(threeDigitWords(rest))
  }

  const words = parts.join(' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// ---- Shared chart base options ----

function baseChartOptions(baseCurrency: string, dec: number): ApexOptions {
  return {
    chart: {
      background: 'transparent',
      foreColor: '#6B7A90',
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: false },
    },
    grid: { borderColor: '#1E2836', strokeDashArray: 3 },
    xaxis: {
      type: 'datetime',
      labels: { style: { colors: '#6B7A90', fontSize: '11px' } },
      axisBorder: { color: '#1E2836' },
      axisTicks: { color: '#1E2836' },
    },
    yaxis: {
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => fmtAxis(val, baseCurrency),
      },
    },
    tooltip: {
      theme: 'dark',
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number) => fmtCurrency(val, baseCurrency, dec) },
    },
    stroke: { curve: 'smooth', width: 2 },
    dataLabels: { enabled: false },
    legend: {
      labels: { colors: '#A0AABA' },
      fontSize: '12px',
    },
  }
}

interface Member { id: string; name: string }

// ---- Component ----

export default function Portfolio() {
  const [, startTransition] = useTransition()

  const [data, setData] = useState<PortfolioData | null>(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      if (!uid) return null
      return readPortfolioCache(uid) as PortfolioData | null
    } catch { return null }
  })
  const [loading, setLoading] = useState(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      return !(uid && readPortfolioCache(uid) !== null)
    } catch { return true }
  })
  const [range, setRange] = useState<Range>('MAX')
  const [liveSummary, setLiveSummary] = useState<LiveSummary | null>(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      if (!uid) return null
      return readLiveSummaryCache(uid) as LiveSummary | null
    } catch { return null }
  })
  // viewMode is 'mine', 'family', or a member's user ID
  const [viewMode, setViewMode] = useState('mine')
  const [members, setMembers] = useState<Member[]>([])
  // null = show all; Set = custom selection (chips visible)
  const [xirrVisibleNames, setXirrVisibleNames] = useState<Set<string> | null>(null)
  const isMountRef = useRef(true)

  function getSnapshotCache(mode: string, myUid: string): PortfolioData | null {
    if (mode === 'family') return readFamilyPortfolioCache(myUid) as PortfolioData | null
    const key = mode === 'mine' ? myUid : mode
    return readPortfolioCache(key) as PortfolioData | null
  }

  function getLiveCache(mode: string, myUid: string): LiveSummary | null {
    if (mode === 'family') return readFamilyLiveSummaryCache(myUid) as LiveSummary | null
    const key = mode === 'mine' ? myUid : mode
    return readLiveSummaryCache(key) as LiveSummary | null
  }

  async function loadSnapshots(mode: string) {
    const uid = localStorage.getItem('sch_uid')
    try {
      let endpoint: string
      if (mode === 'family') endpoint = '/portfolio/family/snapshots'
      else if (mode === 'mine') endpoint = '/portfolio/snapshots'
      else endpoint = `/portfolio/snapshots?forUserId=${mode}`

      const res = await api.get(endpoint)
      if (uid) {
        if (mode === 'family') writeFamilyPortfolioCache(uid, res.data)
        else writePortfolioCache(mode === 'mine' ? uid : mode, res.data)
      }
      startTransition(() => { setData(res.data as PortfolioData) })
    } catch { startTransition(() => { setData(null) }) }
    finally { startTransition(() => { setLoading(false) }) }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function loadAggregate(mode: string, allMemberIds: string[]) {
    const uid = localStorage.getItem('sch_uid')
    if (!uid) return
    try {
      // 'mine' = just me, 'family' = all, memberId = just that member
      const allUserIds = mode === 'family' ? [uid, ...allMemberIds] : [mode === 'mine' ? uid : mode]

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const perUser: { holdings: any[]; lots: any[]; values: any[]; prices: any[] }[] = await Promise.all(
        allUserIds.map(async (userId) => {
          const param = userId !== uid ? `?forUserId=${userId}` : ''
          const [hRes, lotsRes, valuesRes, pricesRes] = await Promise.all([
            api.get(`/holdings${param}`),
            api.get(`/holdings/lots/bulk${param}`),
            api.get(`/holdings/values/bulk${param}`),
            api.get(`/assets/prices${param}`),
          ])
          return {
            holdings: hRes.data.holdings ?? [],
            lots: lotsRes.data.lots ?? [],
            values: valuesRes.data.values ?? [],
            prices: pricesRes.data.prices ?? [],
          }
        })
      )

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const holdings: any[] = perUser.flatMap(u => u.holdings)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const allLots: any[] = perUser.flatMap(u => u.lots)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const allValues: any[] = perUser.flatMap(u => u.values)
      // Deduplicate prices by asset_id - prefer non-null price
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const priceMap = new Map<string, any>()
      for (const u of perUser) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const p of u.prices as any[]) {
          if (!priceMap.has(p.asset_id) || p.price !== null) priceMap.set(p.asset_id, p)
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const prices: any[] = [...priceMap.values()]

      const profileRes = await api.get('/auth/me')
      const bc: string = profileRes.data.base_currency ?? 'INR'

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const currencies = [...new Set(holdings.map((h: any) => h.currency).filter((c: string) => c !== bc))]
      let liveRates: Record<string, number> = {}
      if (currencies.length > 0) {
        const fxRes = await api.get(`/fx/rates?currencies=${currencies.join(',')}`)
        liveRates = fxRes.data.rates ?? {}
      }

      const catMap = new Map<string, CatSummary>()

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const h of holdings) {
        if (h.status !== 'active') continue
        const dec = h.currency_decimals ?? 2
        const divisor = 10 ** dec
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const lots: any[] = allLots.filter((l: any) => l.holding_id === h.id)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const values: any[] = allValues.filter((v: any) => v.holding_id === h.id)

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const openBuys = lots.filter((l: any) => l.transaction_type === 'buy' && parseFloat(l.remaining_quantity ?? '0') > 0)
        let costBasisMinor = 0
        for (const lot of openBuys) {
          const rem = parseFloat(lot.remaining_quantity ?? '0')
          costBasisMinor += rem * parseFloat(lot.price_per_unit)
        }
        // Buys minus sells, so an over-sold holding reads negative instead of clamping to zero.
        const qtyHeld = netQtyHeld(lots)
        const costBasisMajor = costBasisMinor / divisor

        let currentValueMajor: number | null = null
        if (h.update_mode === 'api' && qtyHeld !== 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const ps = prices.find((p: any) => p.asset_id === h.asset_id)
          if (ps?.price) currentValueMajor = qtyHeld * parseFloat(ps.price)
        } else if (h.locked_unit_cost != null && qtyHeld !== 0) {
          currentValueMajor = qtyHeld * h.locked_unit_cost
        } else if (h.update_mode === 'manual' && values.length > 0) {
          currentValueMajor = parseFloat(values[0].value) / divisor
        }

        const unrealizedPnl = currentValueMajor !== null && costBasisMajor > 0 ? currentValueMajor - costBasisMajor : null

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sells = lots.filter((l: any) => l.transaction_type === 'sell' && l.cost_basis_minor != null)
        let realizedPnl: number | null = sells.length > 0 ? 0 : null
        for (const sell of sells) {
          const proceeds = parseFloat(sell.quantity) * parseFloat(sell.price_per_unit)
          realizedPnl! += (proceeds - parseFloat(sell.cost_basis_minor)) / divisor
        }

        let rawCashFlows: Array<{ amount: number; date: Date }> | null = null
        if (h.update_mode === 'api' && currentValueMajor !== null && qtyHeld > 0 && lots.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const sortedLots = [...lots].sort((a: any, b: any) =>
            new Date(a.transaction_date).getTime() - new Date(b.transaction_date).getTime()
          )
          const effectiveLots = trimLotsToCurrentPosition(sortedLots)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          rawCashFlows = effectiveLots.map((l: any) => ({
            amount: l.transaction_type === 'buy'
              ? -(parseFloat(l.quantity) * parseFloat(l.price_per_unit) / divisor)
              : +(parseFloat(l.quantity) * parseFloat(l.price_per_unit) / divisor),
            date: new Date(l.transaction_date.slice(0, 10)),
          }))
        }

        const key = h.data_type ?? 'other'
        if (!catMap.has(key)) catMap.set(key, { currency: h.currency, decimals: dec, invested: 0, currentValue: 0, pnl: 0, realizedPnl: null, hasValue: false, cashFlows: [], portfolioXirr: null })
        const cat = catMap.get(key)!
        cat.invested += costBasisMajor
        if (currentValueMajor !== null) { cat.currentValue += currentValueMajor; cat.hasValue = true }
        if (unrealizedPnl !== null) cat.pnl += unrealizedPnl
        if (realizedPnl !== null) cat.realizedPnl = (cat.realizedPnl ?? 0) + realizedPnl
        if (rawCashFlows) cat.cashFlows.push(...rawCashFlows)
      }

      const summaryByCategory: Record<string, CatSummary> = {}
      for (const [key, s] of catMap.entries()) {
        if (s.cashFlows.length > 0 && s.currentValue > 0) {
          const cfs = [...s.cashFlows, { amount: s.currentValue, date: new Date() }]
          cfs.sort((a, b) => a.date.getTime() - b.date.getTime())
          s.portfolioXirr = computeReturn(cfs)
        }
        summaryByCategory[key] = s
      }

      let invested = 0, currentValue = 0, pnl = 0, realizedPnl: number | null = null, hasValue = false
      const allCashFlows: Array<{ amount: number; date: Date }> = []
      for (const s of Object.values(summaryByCategory)) {
        const rate = s.currency === bc ? 1 : (liveRates[s.currency] ?? null)
        if (rate === null) continue
        invested += s.invested * rate
        if (s.hasValue) { currentValue += s.currentValue * rate; hasValue = true }
        pnl += s.pnl * rate
        if (s.realizedPnl !== null) realizedPnl = (realizedPnl ?? 0) + s.realizedPnl * rate
        allCashFlows.push(...s.cashFlows.map(cf => ({ ...cf, amount: cf.amount * rate })))
      }

      let overallXirr: number | null = null
      if (allCashFlows.length > 0 && currentValue > 0) {
        const cfs = [...allCashFlows, { amount: currentValue, date: new Date() }]
        cfs.sort((a, b) => a.date.getTime() - b.date.getTime())
        overallXirr = computeReturn(cfs)
      }

      const freshSummary: LiveSummary = {
        summaryByCategory,
        aggregate: { invested, currentValue, pnl, realizedPnl, hasValue, overallXirr },
        baseCurrency: bc,
        fxRates: liveRates,
      }
      startTransition(() => { setLiveSummary(freshSummary) })
      try {
        if (mode === 'family') writeFamilyLiveSummaryCache(uid, freshSummary)
        else writeLiveSummaryCache(mode === 'mine' ? uid : mode, freshSummary)
      } catch {}
    } catch { /* non-fatal */ }
  }

  // Mount: load members from cache or API, fire initial data load for 'mine' mode
  useEffect(() => {
    const cachedMembers = readTTL<Member[]>('sch_members', 30 * 60 * 1000)
    if (cachedMembers) {
      setMembers(cachedMembers)
    } else {
      api.get('/connections/members')
        .then(res => {
          const mems = res.data.members as Member[]
          writeTTL('sch_members', mems)
          setMembers(mems)
        })
        .catch(() => {})
    }
    loadSnapshots('mine')
    loadAggregate('mine', [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ViewMode change: swap to cached data for new mode immediately, then fetch fresh.
  // If no cache exists, keep current content visible (don't wipe to null) - prevents layout collapse mid-load.
  useEffect(() => {
    if (isMountRef.current) { isMountRef.current = false; return }
    const uid = localStorage.getItem('sch_uid')
    if (!uid) return

    const cachedData = getSnapshotCache(viewMode, uid)
    const cachedLive = getLiveCache(viewMode, uid)

    if (cachedData) { startTransition(() => { setData(cachedData); setLoading(false) }) }
    else startTransition(() => { setLoading(true) })

    if (cachedLive) startTransition(() => { setLiveSummary(cachedLive) })

    loadSnapshots(viewMode)
    loadAggregate(viewMode, members.map(m => m.id))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode])

  const filtered = useMemo(() => {
    if (!data) return []
    return filterByRange(data.snapshots, range)
  }, [data, range])

  const { baseCurrency, fxRates, currencyDecimals, baseDec } = useMemo(() => {
    const bc = data?.base_currency ?? 'INR'
    return {
      baseCurrency: bc,
      fxRates: data?.fx_rates ?? {},
      currencyDecimals: data?.currency_decimals ?? {},
      baseDec: (data?.currency_decimals ?? {})[bc] ?? 2,
    }
  }, [data])

  const categoryKeys = useMemo(() => {
    if (!liveSummary) return []
    return CATEGORY_ORDER.filter(k => liveSummary.summaryByCategory[k])
      .concat(Object.keys(liveSummary.summaryByCategory).filter(k => !CATEGORY_ORDER.includes(k)))
  }, [liveSummary])

  const categoryAllocations = useMemo((): Record<string, number> => {
    if (!liveSummary) return {}
    const { summaryByCategory, baseCurrency: bc, fxRates: liveRates } = liveSummary
    const vals: Record<string, number> = {}
    let total = 0
    for (const [key, s] of Object.entries(summaryByCategory)) {
      const rate = s.currency === bc ? 1 : (liveRates[s.currency] ?? 1)
      const v = s.hasValue ? s.currentValue * rate : s.invested * rate
      vals[key] = v
      total += v
    }
    const pcts: Record<string, number> = {}
    for (const [key, v] of Object.entries(vals)) {
      pcts[key] = total > 0 ? (v / total) * 100 : 0
    }
    return pcts
  }, [liveSummary])

  // Net worth series + EMA(12), with a live point appended for today.
  //
  // Snapshots are captured by the Friday cron, so without this the chart stops at the last
  // Friday and never shows what the portfolio is worth right now. liveSummary.aggregate
  // .currentValue is already converted to base currency, so it drops straight in.
  //
  // Only appended when it is strictly newer than the last snapshot. On a Friday the cron has
  // already run, and appending a second point for the same day would put two points on one
  // date and let the EMA count it twice.
  const { netWorthSeries, livePoint } = useMemo(() => {
    if (filtered.length === 0) return { netWorthSeries: [] as ApexOptions['series'], livePoint: null as null | { x: number; y: number } }
    const points = filtered.map(s => ({
      x: new Date(s.snapshot_date).getTime(),
      y: parseFloat(snapshotTotal(s, fxRates, currencyDecimals, baseCurrency).toFixed(2)),
    }))

    let live: { x: number; y: number } | null = null
    const agg = liveSummary?.aggregate
    if (agg?.hasValue && agg.currentValue > 0 && liveSummary?.baseCurrency === baseCurrency) {
      const now = Date.now()
      if (now > points[points.length - 1].x) {
        live = { x: now, y: parseFloat(agg.currentValue.toFixed(2)) }
        points.push(live)
      }
    }

    return {
      netWorthSeries: [
        { name: 'Net Worth', data: points },
        { name: 'EMA (12)', data: computeEMA(points, 12) },
      ] as ApexOptions['series'],
      livePoint: live,
    }
  }, [filtered, fxRates, currencyDecimals, baseCurrency, liveSummary])

  // Category stacked series - sorted largest→smallest so biggest category is at the bottom of the stack
  const { categorySeries, categoryColors } = useMemo(() => {
    if (filtered.length === 0) return { categorySeries: [], categoryColors: [] }
    const cats = [...new Set(filtered.flatMap(s => s.entries.map(e => e.asset_category)))]
    const entries = cats.map(cat => ({
      cat,
      data: filtered.map(s => {
        const total = s.entries
          .filter(e => e.asset_category === cat)
          .reduce((sum, e) => sum + entryValueMajor(e, fxRates, currencyDecimals, baseCurrency), 0)
        return { x: new Date(s.snapshot_date).getTime(), y: total > 0 ? parseFloat(total.toFixed(2)) : null as number | null }
      }),
    }))
    const lastIdx = filtered.length - 1
    entries.sort((a, b) => ((b.data[lastIdx] as {y: number})?.y ?? 0) - ((a.data[lastIdx] as {y: number})?.y ?? 0))
    return {
      categorySeries: entries.map(e => ({ name: humanize(e.cat), data: e.data })),
      categoryColors: entries.map(e => CATEGORY_COLORS[e.cat] ?? '#9B86BD'),
    }
  }, [filtered, fxRates, currencyDecimals, baseCurrency])

  // XIRR series - per asset + portfolio aggregate.
  // Group by asset_id so family mode (which stores one aggregated entry per asset) shows one line per asset.
  const { xirrSeries, xirrColors } = useMemo(() => {
    if (filtered.length === 0) return { xirrSeries: [], xirrColors: [] }

    const assetIds = [...new Set(filtered.flatMap(s => s.entries.map(e => e.asset_id)))]

    const holdingSeries = assetIds.map(aId => {
      const nameEntry = filtered.flatMap(s => s.entries).find(e => e.asset_id === aId)
      return {
        name: nameEntry?.asset_name ?? aId.slice(0, 8),
        data: filtered.map(s => {
          const e = s.entries.find(entry => entry.asset_id === aId)
          return {
            x: new Date(s.snapshot_date).getTime(),
            y: e?.xirr != null ? parseFloat((e.xirr * 100).toFixed(2)) : null,
          }
        }),
      }
    })

    const portfolioSeries = {
      name: 'Portfolio',
      data: filtered
        .filter(s => s.portfolio_xirr != null)
        .map(s => ({
          x: new Date(s.snapshot_date).getTime(),
          y: parseFloat(((s.portfolio_xirr ?? 0) * 100).toFixed(2)),
        })),
    }

    const allSeries = [...holdingSeries]
    const allColors = assetIds.map((_, i) => XIRR_COLORS[i % XIRR_COLORS.length])

    if (portfolioSeries.data.length > 0) {
      allSeries.push(portfolioSeries)
      allColors.push('#FFFFFF')
    }

    return { xirrSeries: allSeries, xirrColors: allColors }
  }, [filtered])

  // Asset names present in the latest snapshot - these are currently held
  const activeAssetNames = useMemo(() => {
    if (filtered.length === 0) return new Set<string>()
    const lastSnap = filtered[filtered.length - 1]
    const names = new Set<string>()
    for (const e of lastSnap.entries) names.add(e.asset_name)
    return names
  }, [filtered])

  const displayedXirrSeries = useMemo(() => {
    if (xirrVisibleNames === null) return xirrSeries
    return xirrSeries.filter(s => xirrVisibleNames.has(s.name))
  }, [xirrSeries, xirrVisibleNames])

  const displayedXirrColors = useMemo(() => {
    if (xirrVisibleNames === null) return xirrColors
    return xirrSeries
      .map((s, i) => ({ name: s.name, color: xirrColors[i] }))
      .filter(({ name }) => xirrVisibleNames.has(name))
      .map(({ color }) => color)
  }, [xirrSeries, xirrColors, xirrVisibleNames])

  // Allocation trend: % of portfolio value per category per snapshot
  const { allocationTrendSeries, allocationTrendColors } = useMemo(() => {
    if (filtered.length === 0) return { allocationTrendSeries: [], allocationTrendColors: [] }
    const cats = [...new Set(filtered.flatMap(s => s.entries.map(e => e.asset_category)))]
    const series = cats.map(cat => ({
      name: CATEGORY_LABEL[cat] ?? humanize(cat),
      cat,
      data: filtered.map(s => {
        const total = s.entries.reduce((sum, e) => sum + entryValueMajor(e, fxRates, currencyDecimals, baseCurrency), 0)
        const catVal = s.entries
          .filter(e => e.asset_category === cat)
          .reduce((sum, e) => sum + entryValueMajor(e, fxRates, currencyDecimals, baseCurrency), 0)
        return {
          x: new Date(s.snapshot_date).getTime(),
          y: total > 0 ? parseFloat(((catVal / total) * 100).toFixed(2)) : null as number | null,
        }
      }),
    }))
    return {
      allocationTrendSeries: series.map(s => ({ name: s.name, data: s.data })),
      allocationTrendColors: cats.map(c => CATEGORY_COLORS[c] ?? '#9B86BD'),
    }
  }, [filtered, fxRates, currencyDecimals, baseCurrency])

  const { categoryXirrSeries, categoryXirrColors } = useMemo(() => {
    if (filtered.length === 0) return { categoryXirrSeries: [], categoryXirrColors: [] }
    const cats = [...new Set(filtered.flatMap(s => s.entries.map(e => e.asset_category)))]
      .filter(cat => cat !== 'bank_balance')
    const entries = cats.map(cat => ({
      cat,
      data: filtered.map(s => {
        const catEntries = s.entries.filter(e => e.asset_category === cat && e.xirr != null)
        if (catEntries.length === 0) return { x: new Date(s.snapshot_date).getTime(), y: null as number | null }
        let totalValue = 0, weightedXirr = 0
        for (const e of catEntries) {
          const val = entryValueMajor(e, fxRates, currencyDecimals, baseCurrency)
          totalValue += val
          weightedXirr += (e.xirr as number) * val
        }
        const avg = totalValue > 0 ? weightedXirr / totalValue : null
        return { x: new Date(s.snapshot_date).getTime(), y: avg != null ? parseFloat((avg * 100).toFixed(2)) : null as number | null }
      }),
    }))
    return {
      categoryXirrSeries: entries.map(e => ({ name: humanize(e.cat), data: e.data })),
      categoryXirrColors: entries.map(e => CATEGORY_COLORS[e.cat] ?? '#9B86BD'),
    }
  }, [filtered, fxRates, currencyDecimals, baseCurrency])

  // XIRR attribution: per-category contribution to portfolio XIRR (weight * category_xirr)
  const { xirrContributionSeries, xirrContributionColors } = useMemo(() => {
    if (filtered.length === 0) return { xirrContributionSeries: [], xirrContributionColors: [] }
    const cats = [...new Set(filtered.flatMap(s => s.entries.map(e => e.asset_category)))]
      .filter(cat => cat !== 'bank_balance')

    const catSeries = cats.map(cat => ({
      name: CATEGORY_LABEL[cat] ?? humanize(cat),
      cat,
      data: filtered.map(s => {
        const total = s.entries.reduce((sum, e) => sum + entryValueMajor(e, fxRates, currencyDecimals, baseCurrency), 0)
        if (total <= 0) return { x: new Date(s.snapshot_date).getTime(), y: null as number | null }
        const catEntries = s.entries.filter(e => e.asset_category === cat && e.xirr != null)
        if (catEntries.length === 0) return { x: new Date(s.snapshot_date).getTime(), y: null as number | null }
        let catValue = 0, weightedXirr = 0
        for (const e of catEntries) {
          const val = entryValueMajor(e, fxRates, currencyDecimals, baseCurrency)
          catValue += val
          weightedXirr += (e.xirr as number) * val
        }
        const catXirr = catValue > 0 ? weightedXirr / catValue : null
        if (catXirr === null) return { x: new Date(s.snapshot_date).getTime(), y: null as number | null }
        const weight = catValue / total
        return {
          x: new Date(s.snapshot_date).getTime(),
          y: parseFloat(((weight * catXirr) * 100).toFixed(2)),
        }
      }),
    }))

    const portfolioSeries = {
      name: 'Portfolio (actual)',
      data: filtered
        .filter(s => s.portfolio_xirr != null)
        .map(s => ({
          x: new Date(s.snapshot_date).getTime(),
          y: parseFloat(((s.portfolio_xirr ?? 0) * 100).toFixed(2)),
        })),
    }

    const allSeries = catSeries.map(s => ({ name: s.name, data: s.data }))
    const allColors = cats.map(c => CATEGORY_COLORS[c] ?? '#9B86BD')
    if (portfolioSeries.data.length > 0) {
      allSeries.push(portfolioSeries)
      allColors.push('#FFFFFF')
    }

    return { xirrContributionSeries: allSeries, xirrContributionColors: allColors }
  }, [filtered, fxRates, currencyDecimals, baseCurrency])

  // Table data for each chart
  const netWorthTableData = useMemo((): TableData => {
    if (!netWorthSeries || netWorthSeries.length === 0) return { columns: [], rows: [] }
    const nwData = (netWorthSeries[0] as ChartSeries).data
    const emaData = (netWorthSeries[1] as ChartSeries | undefined)?.data ?? []
    const rows = [...nwData].reverse().map((pt, i) => {
      const ri = nwData.length - 1 - i
      const emaVal = emaData[ri]?.y
      return [
        fmtDate(pt.x),
        fmtCurrency(pt.y ?? 0, baseCurrency, baseDec),
        emaVal != null ? fmtCurrency(emaVal, baseCurrency, baseDec) : '-',
      ]
    })
    return { columns: ['Date', 'Net Worth', 'EMA (12)'], rows }
  }, [netWorthSeries, baseCurrency, baseDec])

  const categoryTableData = useMemo((): TableData => {
    if (categorySeries.length === 0) return { columns: [], rows: [] }
    const series = categorySeries as ChartSeries[]
    const n = series[0].data.length
    const rows: (string | null)[][] = []
    for (let i = n - 1; i >= 0; i--) {
      const ts = series[0].data[i].x
      const vals = series.map(s => s.data[i]?.y ?? 0)
      const total = vals.reduce((a, b) => a + b, 0)
      rows.push([
        fmtDate(ts),
        ...vals.map(v => fmtCurrency(v, baseCurrency, baseDec)),
        fmtCurrency(total, baseCurrency, baseDec),
      ])
    }
    return { columns: ['Date', ...series.map(s => s.name), 'Total'], rows }
  }, [categorySeries, baseCurrency, baseDec])

  const allocationTrendTableData = useMemo((): TableData => {
    if (allocationTrendSeries.length === 0) return { columns: [], rows: [] }
    const series = allocationTrendSeries as ChartSeries[]
    const n = series[0].data.length
    const rows: (string | null)[][] = []
    for (let i = n - 1; i >= 0; i--) {
      const ts = series[0].data[i].x
      rows.push([
        fmtDate(ts),
        ...series.map(s => {
          const y = s.data[i]?.y
          return y != null ? `${(y as number).toFixed(1)}%` : '-'
        }),
      ])
    }
    return { columns: ['Date', ...series.map(s => s.name)], rows }
  }, [allocationTrendSeries])

  const xirrTableData = useMemo((): TableData => {
    if (displayedXirrSeries.length === 0) return { columns: [], rows: [] }
    const series = displayedXirrSeries as ChartSeries[]
    const tsSet = new Set<number>()
    for (const s of series) for (const pt of s.data) tsSet.add(pt.x)
    const timestamps = [...tsSet].sort((a, b) => b - a)
    const rows = timestamps.map(ts => [
      fmtDate(ts),
      ...series.map(s => {
        const pt = s.data.find(p => p.x === ts)
        return pt?.y != null ? `${pt.y.toFixed(2)}%` : '-'
      }),
    ])
    return { columns: ['Date', ...series.map(s => s.name)], rows }
  }, [displayedXirrSeries])

  const categoryXirrTableData = useMemo((): TableData => {
    if (categoryXirrSeries.length === 0) return { columns: [], rows: [] }
    const series = categoryXirrSeries as ChartSeries[]
    const n = series[0].data.length
    const rows: (string | null)[][] = []
    for (let i = n - 1; i >= 0; i--) {
      const ts = series[0].data[i].x
      rows.push([
        fmtDate(ts),
        ...series.map(s => {
          const y = s.data[i]?.y
          return y != null ? `${(y as number).toFixed(2)}%` : '-'
        }),
      ])
    }
    return { columns: ['Date', ...series.map(s => s.name)], rows }
  }, [categoryXirrSeries])

  const xirrContributionTableData = useMemo((): TableData => {
    if (xirrContributionSeries.length === 0) return { columns: [], rows: [] }
    const series = xirrContributionSeries as ChartSeries[]
    const tsSet = new Set<number>()
    for (const s of series) for (const pt of s.data) tsSet.add(pt.x)
    const timestamps = [...tsSet].sort((a, b) => b - a)
    const rows = timestamps.map(ts => [
      fmtDate(ts),
      ...series.map(s => {
        const pt = s.data.find(p => p.x === ts)
        return pt?.y != null ? `${pt.y.toFixed(2)}%` : '-'
      }),
    ])
    return { columns: ['Date', ...series.map(s => s.name)], rows }
  }, [xirrContributionSeries])

  // Stats
  const stats = useMemo(() => {
    if (filtered.length === 0) return null
    const latest = filtered[filtered.length - 1]
    const latestTotal = snapshotTotal(latest, fxRates, currencyDecimals, baseCurrency)

    // Week-over-week: compare last two snapshots in the full (unfiltered) dataset
    let weekChange: number | null = null
    let weekChangePct: number | null = null
    if (data && data.snapshots.length >= 2) {
      const allSnaps = data.snapshots
      const prev = allSnaps[allSnaps.length - 2]
      const prevTotal = snapshotTotal(prev, fxRates, currencyDecimals, baseCurrency)
      weekChange = latestTotal - prevTotal
      weekChangePct = prevTotal > 0 ? (weekChange / prevTotal) * 100 : null
    }

    // Period change: first to last within the selected range
    const firstInRange = filtered[0]
    const firstTotal = snapshotTotal(firstInRange, fxRates, currencyDecimals, baseCurrency)
    const periodChange = latestTotal - firstTotal
    const periodChangePct = firstTotal > 0 ? (periodChange / firstTotal) * 100 : null
    const periodStart = firstInRange.snapshot_date.slice(0, 10)

    return {
      latestTotal,
      latestDate: latest.snapshot_date.slice(0, 10),
      weekChange,
      weekChangePct,
      periodChange,
      periodChangePct,
      periodStart,
      isSinglePoint: filtered.length === 1,
    }
  }, [filtered, data, fxRates, currencyDecimals, baseCurrency])

  // Chart options
  const netWorthOptions = useMemo((): ApexOptions => ({
    ...baseChartOptions(baseCurrency, baseDec),
    colors: ['#C9973A', '#7EA8F8'],
    fill: {
      type: ['gradient', 'solid'],
      gradient: { shade: 'dark', shadeIntensity: 1, type: 'vertical', opacityFrom: 0.35, opacityTo: 0.02, stops: [0, 100] },
      opacity: [1, 0],
    },
    stroke: { curve: 'smooth', width: [2, 1.5], dashArray: [0, 5] },
    chart: {
      ...baseChartOptions(baseCurrency, baseDec).chart,
      type: 'area',
    },
    yaxis: {
      logarithmic: true,
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => fmtAxis(val, baseCurrency),
      },
    },
    // The live point is today's value, not a recorded snapshot, so it is marked. Every other
    // point on this line came from the Friday cron, and without the mark the chart silently
    // mixes a value computed a moment ago into stored history.
    //
    // A point annotation rather than markers.discrete: ApexCharts skips the marker group
    // entirely when the base size is 0, so a discrete entry never renders.
    annotations: livePoint
      ? { points: [{
          x: livePoint.x, y: livePoint.y,
          marker: { size: 5, fillColor: '#C9973A', strokeColor: '#0D1117', strokeWidth: 2 },
          label: {
            text: 'Live', borderColor: '#C9973A', offsetY: -6,
            style: { background: '#C9973A', color: '#0D1117', fontSize: '10px', fontWeight: 600 },
          },
        }] }
      : { points: [] },
  }), [baseCurrency, baseDec, livePoint])

  const categoryOptions = useMemo((): ApexOptions => ({
    ...baseChartOptions(baseCurrency, baseDec),
    colors: categoryColors.length > 0 ? categoryColors : ['#C9973A'],
    fill: { opacity: 0.35 },
    chart: {
      ...baseChartOptions(baseCurrency, baseDec).chart,
      type: 'area',
    },
    yaxis: {
      logarithmic: true,
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => fmtAxis(val, baseCurrency),
      },
    },
    tooltip: {
      theme: 'dark',
      shared: true,
      intersect: false,
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number | null) => val != null ? fmtCurrency(val, baseCurrency, baseDec) : '' },
    },
  }), [baseCurrency, baseDec, categoryColors])

  const xirrOptions = useMemo((): ApexOptions => ({
    ...baseChartOptions(baseCurrency, baseDec),
    colors: displayedXirrColors.length > 0 ? displayedXirrColors : ['#C9973A'],
    chart: {
      ...baseChartOptions(baseCurrency, baseDec).chart,
      type: 'line',
    },
    yaxis: {
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => `${val.toFixed(1)}%`,
      },
    },
    tooltip: {
      theme: 'dark',
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number | null) => val != null ? `${val.toFixed(2)}%` : '' },
    },
    stroke: { curve: 'smooth', width: 2, dashArray: displayedXirrSeries.map((s, i) => i === displayedXirrSeries.length - 1 && s.name === 'Portfolio' ? 6 : 0) },
  }), [baseCurrency, baseDec, displayedXirrColors, displayedXirrSeries])

  const allocationTrendOptions = useMemo((): ApexOptions => ({
    ...baseChartOptions(baseCurrency, baseDec),
    colors: allocationTrendColors.length > 0 ? allocationTrendColors : ['#C9973A'],
    chart: {
      ...baseChartOptions(baseCurrency, baseDec).chart,
      type: 'line',
    },
    yaxis: {
      min: 0,
      max: 100,
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => `${val.toFixed(0)}%`,
      },
    },
    tooltip: {
      theme: 'dark',
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number | null) => val != null ? `${val.toFixed(1)}%` : '' },
    },
    stroke: { curve: 'smooth', width: 2 },
    markers: { size: 0, hover: { size: 5 } },
  }), [baseCurrency, baseDec, allocationTrendColors])

  const categoryXirrOptions = useMemo((): ApexOptions => ({
    ...baseChartOptions(baseCurrency, baseDec),
    colors: categoryXirrColors.length > 0 ? categoryXirrColors : ['#C9973A'],
    chart: {
      ...baseChartOptions(baseCurrency, baseDec).chart,
      type: 'line',
    },
    yaxis: {
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => `${val.toFixed(1)}%`,
      },
    },
    tooltip: {
      theme: 'dark',
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number | null) => val != null ? `${val.toFixed(2)}%` : '' },
    },
    stroke: { curve: 'smooth', width: 2 },
    markers: { size: 0, hover: { size: 5 } },
  }), [baseCurrency, baseDec, categoryXirrColors])

  const xirrContributionOptions = useMemo((): ApexOptions => ({
    ...baseChartOptions(baseCurrency, baseDec),
    colors: xirrContributionColors.length > 0 ? xirrContributionColors : ['#C9973A'],
    chart: {
      ...baseChartOptions(baseCurrency, baseDec).chart,
      type: 'line',
    },
    yaxis: {
      labels: {
        style: { colors: '#6B7A90', fontSize: '11px' },
        formatter: (val: number) => `${val.toFixed(1)}%`,
      },
    },
    tooltip: {
      theme: 'dark',
      x: { format: 'dd MMM yyyy' },
      y: { formatter: (val: number | null) => val != null ? `${val.toFixed(2)}%` : '' },
    },
    stroke: {
      curve: 'smooth',
      width: 2,
      dashArray: xirrContributionSeries.map((s, i) => i === xirrContributionSeries.length - 1 && s.name === 'Portfolio (actual)' ? 6 : 0),
    },
    markers: { size: 0, hover: { size: 5 } },
  }), [baseCurrency, baseDec, xirrContributionColors, xirrContributionSeries])

  // ---- Render ----

  // hasData is independent of loading - keeps charts mounted during mode switches
  const hasData = !!(data && data.snapshots.length > 0)
  const noSnapshots = !loading && !!(data && data.snapshots.length === 0)
  const emptyRange = hasData && filtered.length === 0

  return (
    <div style={{ padding: '32px 24px 48px', width: '100%', boxSizing: 'border-box', color: '#E8EAF0' }}>
      {/* Header. Wraps so the controls drop below the title on a narrow screen: the block
          beside it is flexShrink: 0, so without wrapping here the row keeps its max-content
          width and the member filter and range selector sit off-screen entirely. */}
      <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: 24, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, color: '#E8EAF0' }}>
            {viewMode === 'family'
              ? 'Family Portfolio'
              : viewMode !== 'mine'
                ? (members.find(m => m.id === viewMode)?.name ?? 'Portfolio')
                : 'Portfolio'}
          </h1>
          <div style={{ marginTop: 6, minHeight: 22, fontSize: 15, color: '#A0AABA', fontStyle: 'italic', letterSpacing: 0.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {liveSummary?.aggregate.hasValue ? numToWords(liveSummary.aggregate.currentValue, liveSummary.baseCurrency) : ''}
          </div>
        </div>
        {/* Must be allowed to shrink. With flexShrink: 0 this block kept its max-content
            width of roughly 600px even once the header wrapped it onto its own line, so the
            member filter and range selector still ran off a 375px screen. Shrinking lets its
            own flexWrap take over and stack them instead. */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0, maxWidth: '100%', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {/* Member filter - only shown when connected to family members */}
          {members.length > 0 && (
            <div style={{ display: 'flex', gap: 4, background: '#161C26', borderRadius: 8, padding: 4, border: '1px solid #1E2836', flexWrap: 'wrap' }}>
              {[
                { id: 'mine', label: 'Me' },
                ...members.map(m => ({ id: m.id, label: m.name })),
                { id: 'family', label: 'Family' },
              ].map(opt => (
                <button
                  key={opt.id}
                  onClick={() => setViewMode(opt.id)}
                  style={{
                    padding: '4px 12px', borderRadius: 6, border: 'none', cursor: 'pointer',
                    fontSize: 13, fontWeight: 500, transition: 'all 0.15s',
                    background: viewMode === opt.id ? '#C9973A' : 'transparent',
                    color: viewMode === opt.id ? '#0D1117' : '#6B7A90',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          {/* Range selector - always rendered to prevent layout shift. Wraps like the member
              filter beside it: seven options do not fit a 375px screen in one row. */}
          <div style={{ display: 'flex', gap: 4, background: '#161C26', borderRadius: 8, padding: 4, border: '1px solid #1E2836', opacity: hasData ? 1 : 0.35, flexWrap: 'wrap' }}>
            {RANGES.map(r => (
              <button
                key={r}
                onClick={() => { if (hasData) setRange(r) }}
                disabled={!hasData}
                style={{
                  padding: '4px 12px', borderRadius: 6, border: 'none',
                  cursor: hasData ? 'pointer' : 'default',
                  fontSize: 13, fontWeight: 500, transition: 'all 0.15s',
                  background: hasData && range === r ? '#C9973A' : 'transparent',
                  color: hasData && range === r ? '#0D1117' : '#6B7A90',
                }}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && !data && (
        <div style={{ textAlign: 'center', padding: 80, color: '#6B7A90' }}>Loading portfolio...</div>
      )}

      {noSnapshots && (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <div style={{ color: '#A0AABA', fontSize: 16, marginBottom: 8 }}>No snapshots yet</div>
          <div style={{ color: '#6B7A90', fontSize: 13 }}>
            Snapshots are taken automatically every Friday.
          </div>
        </div>
      )}

      {emptyRange && (
        <div style={{ textAlign: 'center', padding: 60, color: '#6B7A90', fontSize: 14 }}>
          No snapshots in this period. Try a longer range.
        </div>
      )}

      {/* Holdings summary - full per-category breakdown + total, same as Holdings page */}
      {liveSummary && categoryKeys.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 24 }}>
          {categoryKeys.map(key => {
            const s = liveSummary.summaryByCategory[key]
            const bc = liveSummary.baseCurrency
            const liveRates = liveSummary.fxRates
            const label = CATEGORY_LABEL[key] ?? humanize(key)
            const dec = s.decimals
            const rate = s.currency !== bc ? (liveRates[s.currency] ?? null) : null
            const allocPct = categoryAllocations[key] ?? 0
            return (
              <div key={key} style={HS.catRow}>
                <div style={HS.catLabel}>{label}</div>
                <div style={HS.catStats}>
                  {key === 'bank_balance' ? (
                    s.hasValue && (
                      <div style={HS.catStat}>
                        <div style={HS.statLabel}>Balance</div>
                        <div style={HS.statValue}>{s.currency} {fmtMajor(s.currentValue, dec)}</div>
                        <div style={HS.statSub}>current balance</div>
                      </div>
                    )
                  ) : (
                    <div style={HS.catStat}>
                      <div style={HS.statLabel}>Invested</div>
                      <div style={HS.statValue}>{s.currency} {fmtMajor(s.invested, dec)}</div>
                      <div style={HS.statSub}>cost basis</div>
                    </div>
                  )}
                  {key !== 'bank_balance' && s.hasValue && (
                    <div style={HS.catStat}>
                      <div style={HS.statLabel}>Current Value</div>
                      <div style={HS.statValue}>{s.currency} {fmtMajor(s.currentValue, dec)}</div>
                      <div style={HS.statSub}>at market price</div>
                    </div>
                  )}
                  {key !== 'bank_balance' && s.hasValue && s.invested > 0 && (
                    <div style={{ ...HS.catStat, borderLeft: `2px solid ${pnlColor(s.pnl)}30` }}>
                      <div style={HS.statLabel}>Unrealized P&L</div>
                      <div style={{ ...HS.statValue, color: pnlColor(s.pnl) }}>
                        {pnlSign(s.pnl)}{s.currency} {fmtMajor(Math.abs(s.pnl), dec)}
                      </div>
                      <div style={{ ...HS.statSub, color: pnlColor(s.pnl) }}>
                        {pnlSign(s.pnl)}{Math.abs((s.pnl / s.invested) * 100).toFixed(2)}%
                      </div>
                    </div>
                  )}
                  {key !== 'bank_balance' && s.realizedPnl !== null && (
                    <div style={{ ...HS.catStat, borderLeft: `2px solid ${pnlColor(s.realizedPnl)}30` }}>
                      <div style={HS.statLabel}>Realized P&L</div>
                      <div style={{ ...HS.statValue, color: pnlColor(s.realizedPnl) }}>
                        {pnlSign(s.realizedPnl)}{s.currency} {fmtMajor(Math.abs(s.realizedPnl), dec)}
                      </div>
                      <div style={HS.statSub}>locked in</div>
                    </div>
                  )}
                  {key !== 'bank_balance' && s.portfolioXirr !== null && (
                    <div style={{ ...HS.catStat, borderLeft: `2px solid ${pnlColor(s.portfolioXirr)}30` }}>
                      <div style={HS.statLabel}>XIRR</div>
                      <div style={{ ...HS.statValue, color: pnlColor(s.portfolioXirr) }}>
                        {pnlSign(s.portfolioXirr)}{(Math.abs(s.portfolioXirr) * 100).toFixed(1)}%
                      </div>
                      <div style={HS.statSub}>annualized</div>
                    </div>
                  )}
                </div>
                {rate !== null && (
                  <div style={HS.catBase}>
                    <div style={HS.catBaseLabel}>in {bc}</div>
                    {key === 'bank_balance' ? (
                      s.hasValue && (
                        <div style={HS.catBaseRow}>
                          <span style={HS.catBaseSub}>Balance</span>
                          <span style={HS.catBaseVal}>{fmtMajor(s.currentValue * rate, 2)}</span>
                        </div>
                      )
                    ) : (
                      <>
                        <div style={HS.catBaseRow}>
                          <span style={HS.catBaseSub}>Invested</span>
                          <span style={HS.catBaseVal}>{fmtMajor(s.invested * rate, 2)}</span>
                        </div>
                        {s.hasValue && (
                          <div style={HS.catBaseRow}>
                            <span style={HS.catBaseSub}>Current</span>
                            <span style={HS.catBaseVal}>{fmtMajor(s.currentValue * rate, 2)}</span>
                          </div>
                        )}
                        {s.hasValue && s.invested > 0 && (
                          <div style={HS.catBaseRow}>
                            <span style={HS.catBaseSub}>P&L</span>
                            <span style={{ ...HS.catBaseVal, color: pnlColor(s.pnl) }}>
                              {pnlSign(s.pnl)}{fmtMajor(Math.abs(s.pnl) * rate, 2)}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
                {/* Allocation % */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', minWidth: 72, gap: 6 }}>
                  <div style={{ fontSize: 18, fontWeight: 700, color: '#E8E8E8', fontFamily: 'monospace', letterSpacing: '-0.5px' }}>{allocPct.toFixed(1)}%</div>
                  <div style={{ width: 72, height: 4, borderRadius: 2, background: '#1E2836', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(allocPct, 100)}%`, height: '100%', background: CATEGORY_COLORS[key] ?? '#9B86BD', borderRadius: 2 }} />
                  </div>
                  <div style={{ fontSize: 10, color: '#4A4F5E', textTransform: 'uppercase', letterSpacing: 0.5 }}>of portfolio</div>
                </div>
              </div>
            )
          })}

          {/* Total row */}
          {categoryKeys.length > 1 && liveSummary.aggregate.invested > 0 && (
            <div style={HS.aggRow}>
              <div style={HS.aggLabel}>Total</div>
              <div style={HS.catStats}>
                <div style={HS.catStat}>
                  <div style={HS.statLabel}>Invested</div>
                  <div style={HS.statValue}>{liveSummary.baseCurrency} {fmtMajor(liveSummary.aggregate.invested, 2)}</div>
                  <div style={HS.statSub}>all categories</div>
                </div>
                {liveSummary.aggregate.hasValue && (
                  <div style={HS.catStat}>
                    <div style={HS.statLabel}>Current Value</div>
                    <div style={HS.statValue}>{liveSummary.baseCurrency} {fmtMajor(liveSummary.aggregate.currentValue, 2)}</div>
                    <div style={HS.statSub}>at market price</div>
                  </div>
                )}
                {liveSummary.aggregate.hasValue && liveSummary.aggregate.invested > 0 && (
                  <div style={{ ...HS.catStat, borderLeft: `2px solid ${pnlColor(liveSummary.aggregate.pnl)}30` }}>
                    <div style={HS.statLabel}>Unrealized P&L</div>
                    <div style={{ ...HS.statValue, color: pnlColor(liveSummary.aggregate.pnl) }}>
                      {pnlSign(liveSummary.aggregate.pnl)}{liveSummary.baseCurrency} {fmtMajor(Math.abs(liveSummary.aggregate.pnl), 2)}
                    </div>
                    <div style={{ ...HS.statSub, color: pnlColor(liveSummary.aggregate.pnl) }}>
                      {pnlSign(liveSummary.aggregate.pnl)}{Math.abs((liveSummary.aggregate.pnl / liveSummary.aggregate.invested) * 100).toFixed(2)}%
                    </div>
                  </div>
                )}
                {liveSummary.aggregate.realizedPnl !== null && (
                  <div style={{ ...HS.catStat, borderLeft: `2px solid ${pnlColor(liveSummary.aggregate.realizedPnl)}30` }}>
                    <div style={HS.statLabel}>Realized P&L</div>
                    <div style={{ ...HS.statValue, color: pnlColor(liveSummary.aggregate.realizedPnl) }}>
                      {pnlSign(liveSummary.aggregate.realizedPnl)}{liveSummary.baseCurrency} {fmtMajor(Math.abs(liveSummary.aggregate.realizedPnl), 2)}
                    </div>
                    <div style={HS.statSub}>locked in</div>
                  </div>
                )}
                {liveSummary.aggregate.overallXirr !== null && (
                  <div style={{ ...HS.catStat, borderLeft: `2px solid ${pnlColor(liveSummary.aggregate.overallXirr)}30` }}>
                    <div style={HS.statLabel}>XIRR</div>
                    <div style={{ ...HS.statValue, color: pnlColor(liveSummary.aggregate.overallXirr) }}>
                      {pnlSign(liveSummary.aggregate.overallXirr)}{(Math.abs(liveSummary.aggregate.overallXirr) * 100).toFixed(1)}%
                    </div>
                    <div style={HS.statSub}>annualized</div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {hasData && !emptyRange && stats && (
        <>
          {/* Net worth chart */}
          <ChartCard title="Net Worth" tableData={netWorthTableData}>
            <ReactApexChart
              options={netWorthOptions}
              series={netWorthSeries}
              type="area"
              height={280}
            />
          </ChartCard>

          {/* Category chart */}
          {categorySeries.length > 0 && (
            <ChartCard title="Value by Asset Type" tableData={categoryTableData}>
              <ReactApexChart
                options={categoryOptions}
                series={categorySeries}
                type="area"
                height={280}
              />
            </ChartCard>
          )}

          {/* Allocation trend chart */}
          {allocationTrendSeries.length > 0 && (
            <ChartCard title="Allocation Trend (%)" tableData={allocationTrendTableData}>
              <ReactApexChart
                options={allocationTrendOptions}
                series={allocationTrendSeries}
                type="line"
                height={280}
              />
            </ChartCard>
          )}

          {/* XIRR chart */}
          {xirrSeries.length > 0 && (
            <ChartCard
              title="XIRR Returns (%)"
              tableData={xirrTableData}
              headerContent={
                <div style={{ padding: '0 8px' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {[
                      {
                        label: 'All',
                        onClick: () => setXirrVisibleNames(null),
                        active: xirrVisibleNames === null,
                      },
                      {
                        label: 'Active Only',
                        onClick: () => {
                          const active = new Set([...activeAssetNames, 'Portfolio'])
                          const valid = new Set(xirrSeries.map(s => s.name))
                          for (const n of [...active]) { if (!valid.has(n)) active.delete(n) }
                          setXirrVisibleNames(active)
                        },
                        active: false,
                      },
                      {
                        label: 'Deselect All',
                        onClick: () => setXirrVisibleNames(new Set()),
                        active: false,
                      },
                    ].map(btn => (
                      <button
                        key={btn.label}
                        onClick={btn.onClick}
                        style={{
                          padding: '3px 10px', borderRadius: 6, fontSize: 11, fontWeight: 500,
                          cursor: 'pointer', border: '1px solid',
                          borderColor: btn.active ? '#C9973A' : '#1E2836',
                          background: btn.active ? '#C9973A22' : 'transparent',
                          color: btn.active ? '#C9973A' : '#6B7A90',
                        }}
                      >{btn.label}</button>
                    ))}
                  </div>
                  {xirrVisibleNames !== null && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8 }}>
                      {xirrSeries.map((s, i) => {
                        const isSelected = xirrVisibleNames.has(s.name)
                        const color = xirrColors[i]
                        return (
                          <button
                            key={s.name}
                            onClick={() => {
                              const next = new Set(xirrVisibleNames)
                              if (isSelected) next.delete(s.name)
                              else next.add(s.name)
                              setXirrVisibleNames(next)
                            }}
                            style={{
                              padding: '2px 9px', borderRadius: 10, fontSize: 11, cursor: 'pointer',
                              border: `1px solid ${isSelected ? color : '#1E2836'}`,
                              background: isSelected ? `${color}22` : 'transparent',
                              color: isSelected ? color : '#3A4556',
                              fontWeight: isSelected ? 500 : 400,
                            }}
                          >{s.name}</button>
                        )
                      })}
                    </div>
                  )}
                </div>
              }
            >
              <ReactApexChart
                options={xirrOptions}
                series={displayedXirrSeries}
                type="line"
                height={280}
              />
            </ChartCard>
          )}

          {/* XIRR by category chart */}
          {categoryXirrSeries.length > 0 && (
            <ChartCard title="XIRR by Category (%)" tableData={categoryXirrTableData}>
              <ReactApexChart
                options={categoryXirrOptions}
                series={categoryXirrSeries}
                type="line"
                height={280}
              />
            </ChartCard>
          )}

          {/* XIRR attribution chart */}
          {xirrContributionSeries.length > 0 && (
            <ChartCard title="XIRR Attribution by Category (%)" tableData={xirrContributionTableData}>
              <ReactApexChart
                options={xirrContributionOptions}
                series={xirrContributionSeries}
                type="line"
                height={280}
              />
            </ChartCard>
          )}

        </>
      )}
    </div>
  )
}

// ---- Sub-components ----

function ChartCard({ title, children, tableData, headerContent }: { title: string; children: React.ReactNode; tableData?: TableData; headerContent?: React.ReactNode }) {
  const [showTable, setShowTable] = useState(false)
  return (
    <div style={{ background: '#161C26', border: '1px solid #1E2836', borderRadius: 12, padding: '20px 12px 8px', marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8, paddingLeft: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: '#A0AABA', flex: 1 }}>{title}</span>
        {tableData && tableData.rows.length > 0 && (
          <button
            onClick={() => setShowTable(v => !v)}
            title={showTable ? 'Hide table' : 'Show data table'}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: '4px 6px',
              color: showTable ? '#C9973A' : '#3A4556',
              borderRadius: 4, lineHeight: 1, marginRight: 4,
            }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
              <rect x="1.5" y="1.5" width="13" height="13" rx="1.5"/>
              <line x1="1.5" y1="5.5" x2="14.5" y2="5.5"/>
              <line x1="5.5" y1="5.5" x2="5.5" y2="14.5"/>
              <line x1="10" y1="5.5" x2="10" y2="14.5"/>
              <line x1="1.5" y1="9.5" x2="14.5" y2="9.5"/>
            </svg>
          </button>
        )}
      </div>
      {headerContent && <div style={{ marginBottom: 8 }}>{headerContent}</div>}
      {children}
      {tableData && showTable && tableData.rows.length > 0 && (
        <div style={{ marginTop: 12, overflowX: 'auto', borderRadius: 8, border: '1px solid #1E2836' }}>
          <div style={{ maxHeight: 272, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ position: 'sticky', top: 0, background: '#111820', zIndex: 1 }}>
                  {tableData.columns.map((col, i) => (
                    <th key={i} style={{
                      padding: '7px 10px',
                      textAlign: i === 0 ? 'left' : 'right',
                      color: '#C9973A',
                      fontWeight: 600,
                      fontSize: 11,
                      letterSpacing: 0.4,
                      textTransform: 'uppercase',
                      borderBottom: '1px solid #1E2836',
                      whiteSpace: 'nowrap',
                    }}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableData.rows.map((row, ri) => (
                  <tr key={ri} style={{ background: ri % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                    {row.map((cell, ci) => (
                      <td key={ci} style={{
                        padding: '5px 10px',
                        textAlign: ci === 0 ? 'left' : 'right',
                        color: ci === 0 ? '#5A6475' : '#C0C8D4',
                        fontFamily: ci === 0 ? 'inherit' : 'monospace',
                        fontSize: 12,
                        borderBottom: '1px solid rgba(30,40,54,0.6)',
                        whiteSpace: 'nowrap',
                      }}>
                        {cell ?? '-'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ---- Holdings-style stat row styles ----
const HS: Record<string, React.CSSProperties> = {
  catRow:       { background: '#161C26', border: '1px solid #1E2733', borderRadius: 10, padding: '14px 18px', display: 'flex', alignItems: 'flex-start', gap: 24, flexWrap: 'wrap' },
  catLabel:     { fontSize: 11, fontWeight: 600, color: '#C9973A', textTransform: 'uppercase', letterSpacing: 0.6, minWidth: 130, paddingTop: 4 },
  aggRow:       { background: '#111820', border: '1px solid #2A3444', borderRadius: 10, padding: '14px 18px', display: 'flex', alignItems: 'flex-start', gap: 24, flexWrap: 'wrap', marginTop: 4 },
  aggLabel:     { fontSize: 11, fontWeight: 700, color: '#E8E8E8', textTransform: 'uppercase', letterSpacing: 0.8, minWidth: 130, paddingTop: 4 },
  catStats:     { display: 'flex', gap: 28, flexWrap: 'wrap', flex: 1 },
  catStat:      { paddingLeft: 0 },
  catBase:      { borderLeft: '1px solid #1E2733', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 5, minWidth: 160 },
  catBaseLabel: { fontSize: 10, fontWeight: 600, color: '#4A4F5E', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
  catBaseRow:   { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  catBaseSub:   { fontSize: 11, color: '#4A4F5E' },
  catBaseVal:   { fontSize: 13, fontWeight: 600, color: '#B0B8C8', fontFamily: 'monospace' },
  statLabel:    { fontSize: 11, color: '#4A4F5E', fontWeight: 500, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  statValue:    { fontSize: 16, fontWeight: 600, color: '#E8E8E8', fontFamily: 'monospace', letterSpacing: '-0.5px' },
  statSub:      { fontSize: 11, color: '#4A4F5E', marginTop: 4 },
}
