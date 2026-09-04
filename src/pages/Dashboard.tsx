import { useEffect, useMemo, useState } from 'react'
import api from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { readHoldingsCache, writeHoldingsCache, readTTL, writeTTL } from '../lib/holdingsCache'
import { xirr, netQtyHeld } from '../lib/finance'
import { humanize, fmtMajor, fmtQty, fmtDisplayDate } from '../lib/format'
import PageLoader from '../components/PageLoader'

// ---- Types ----

interface Holding {
  id: string; asset_id: string; user_id: string; owner_label: string; display_name: string
  currency: string; unit_type: string; update_mode: string; cost_basis_mode: string
  symbol: string | null; data_type: string | null; locked_unit_cost: number | null
  status: string; currency_decimals: number
}
interface Lot {
  id: string; transaction_type: 'buy' | 'sell'
  quantity: string; remaining_quantity: string | null
  price_per_unit: string; cost_basis_minor: string | null
  transaction_date: string; notes: string | null
}
interface HoldingValue {
  id: string; value: string; recorded_at: string; notes: string | null
}
interface PriceStatus {
  asset_id: string; price: string | null; is_stale: boolean; status: string
}
type PairData = [Lot[], HoldingValue[]]
interface PositionMetrics {
  holdingId: string; assetName: string; symbol: string | null
  currency: string; decimals: number; dataType: string; updateMode: string
  qtyHeld: number; costBasisMajor: number
  currentValueMajor: number | null; unrealizedPnl: number | null
  realizedPnl: number | null; rawCashFlows: Array<{ amount: number; date: Date }> | null
}
type CatSummary = {
  currency: string; decimals: number; invested: number; currentValue: number
  pnl: number; realizedPnl: number | null; hasValue: boolean
  cashFlows: Array<{ amount: number; date: Date }>; portfolioXirr: number | null
}
interface Member { id: string; name: string }
interface UserData {
  holdings: Holding[]
  allLots: (Lot & { holding_id: string })[]
  allValues: (HoldingValue & { holding_id: string })[]
  prices: PriceStatus[]
  pairs: PairData[]
}

// ---- Constants ----

const CATEGORY_ORDER = ['equity_india', 'mutual_fund_india', 'equity_us', 'crypto', 'bank_balance']
const CATEGORY_COLORS: Record<string, string> = {
  equity_india: '#C9973A', equity_us: '#7EA8F8', crypto: '#E07840',
  mutual_fund_india: '#3CB371', other: '#9B86BD',
}
const CATEGORY_LABEL: Record<string, string> = {
  equity_india: 'Equity India', mutual_fund_india: 'Mutual Funds India',
  equity_us: 'Equity US', crypto: 'Crypto', bank_balance: 'Bank Balances',
}

function pnlColor(v: number): string { return v > 0 ? '#3CB371' : v < 0 ? '#E05555' : '#6B7A90' }
function pnlSign(v: number): string  { return v > 0 ? '+' : '' }

// ---- Core logic (copied from Holdings) ----

function buildPairs(hs: Holding[], lotRows: (Lot & { holding_id: string })[], valRows: (HoldingValue & { holding_id: string })[]): PairData[] {
  const lotMap = new Map<string, Lot[]>(); const valMap = new Map<string, HoldingValue[]>()
  for (const { holding_id, ...lot } of lotRows) {
    if (!lotMap.has(holding_id)) lotMap.set(holding_id, [])
    lotMap.get(holding_id)!.push(lot as Lot)
  }
  for (const { holding_id, ...val } of valRows) {
    if (!valMap.has(holding_id)) valMap.set(holding_id, [])
    valMap.get(holding_id)!.push(val as HoldingValue)
  }
  return hs.map(h => [lotMap.get(h.id) ?? [], valMap.get(h.id) ?? []])
}

function buildMetrics(hs: Holding[], pairs: PairData[], prices: PriceStatus[]): PositionMetrics[] {
  const safePrice = prices ?? []
  return hs.map((h, i) => {
    const [lots, values] = pairs[i]
    const dec = h.currency_decimals; const divisor = 10 ** dec
    let currentPriceMajor: number | null = null
    if (h.update_mode === 'api') {
      const ps = safePrice.find(p => p.asset_id === h.asset_id)
      currentPriceMajor = ps?.price ? parseFloat(ps.price) : null
    }
    const openBuys = lots.filter(l => l.transaction_type === 'buy' && parseFloat(l.remaining_quantity ?? '0') > 0)
    let costBasisMinor = 0
    for (const lot of openBuys) {
      const rem = parseFloat(lot.remaining_quantity ?? '0'); const price = parseFloat(lot.price_per_unit)
      costBasisMinor += rem * price
    }
    // Buys minus sells, so an over-sold holding reads negative instead of clamping to zero.
    const qtyHeld = netQtyHeld(lots)
    const costBasisMajor = costBasisMinor / divisor
    let currentValueMajor: number | null = null
    if (h.update_mode === 'api' && currentPriceMajor !== null && qtyHeld !== 0) {
      currentValueMajor = qtyHeld * currentPriceMajor
    } else if (h.locked_unit_cost !== null && qtyHeld !== 0) {
      currentValueMajor = qtyHeld * h.locked_unit_cost
    } else if (h.update_mode === 'manual' && values.length > 0) {
      currentValueMajor = parseFloat(values[0].value) / divisor
    }
    let unrealizedPnl: number | null = null
    if (h.update_mode === 'api' && currentValueMajor !== null && costBasisMajor > 0)
      unrealizedPnl = currentValueMajor - costBasisMajor
    const sells = lots.filter(l => l.transaction_type === 'sell' && l.cost_basis_minor != null)
    let realizedPnl: number | null = sells.length > 0 ? 0 : null
    for (const sell of sells) {
      const proceeds = parseFloat(sell.quantity) * parseFloat(sell.price_per_unit)
      realizedPnl! += (proceeds - parseFloat(sell.cost_basis_minor!)) / divisor
    }
    let rawCashFlows: Array<{ amount: number; date: Date }> | null = null
    if (h.update_mode === 'api' && currentPriceMajor !== null && qtyHeld > 0 && lots.length > 0) {
      rawCashFlows = lots.map(l => {
        const qty = parseFloat(l.quantity); const priceMajor = parseFloat(l.price_per_unit) / divisor
        return { amount: l.transaction_type === 'buy' ? -(qty * priceMajor) : +(qty * priceMajor), date: new Date(l.transaction_date.slice(0, 10)) }
      })
    }
    return { holdingId: h.id, assetName: h.display_name, symbol: h.symbol, currency: h.currency, decimals: dec, dataType: h.data_type ?? 'other', updateMode: h.update_mode, qtyHeld, costBasisMajor, currentValueMajor, unrealizedPnl, realizedPnl, rawCashFlows }
  })
}

function buildCatSummary(metrics: PositionMetrics[]): Record<string, CatSummary> {
  const acc = metrics.reduce((a, m) => {
    const key = m.dataType
    if (!a[key]) a[key] = { currency: m.currency, decimals: m.decimals, invested: 0, currentValue: 0, pnl: 0, realizedPnl: null, hasValue: false, cashFlows: [], portfolioXirr: null }
    a[key].invested += m.costBasisMajor
    if (m.currentValueMajor !== null) { a[key].currentValue += m.currentValueMajor; a[key].hasValue = true }
    if (m.unrealizedPnl !== null) a[key].pnl += m.unrealizedPnl
    if (m.realizedPnl !== null) a[key].realizedPnl = (a[key].realizedPnl ?? 0) + m.realizedPnl
    if (m.rawCashFlows !== null && m.currentValueMajor !== null) a[key].cashFlows.push(...m.rawCashFlows)
    return a
  }, {} as Record<string, CatSummary>)
  for (const s of Object.values(acc)) {
    if (s.cashFlows.length > 0 && s.currentValue > 0) {
      const cfs = [...s.cashFlows, { amount: s.currentValue, date: new Date() }]
      cfs.sort((a, b) => a.date.getTime() - b.date.getTime())
      s.portfolioXirr = xirr(cfs)
    }
  }
  return acc
}

function buildAggregate(summary: Record<string, CatSummary>, fxRates: Record<string, number>, baseCurrency: string) {
  let invested = 0, currentValue = 0, pnl = 0, realizedPnl: number | null = null, hasValue = false
  const allCfs: Array<{ amount: number; date: Date }> = []
  for (const s of Object.values(summary)) {
    const rate = s.currency === baseCurrency ? 1 : (fxRates[s.currency] ?? null)
    if (rate === null) continue
    invested += s.invested * rate
    if (s.hasValue) { currentValue += s.currentValue * rate; hasValue = true }
    pnl += s.pnl * rate
    if (s.realizedPnl !== null) realizedPnl = (realizedPnl ?? 0) + s.realizedPnl * rate
    allCfs.push(...s.cashFlows.map(cf => ({ ...cf, amount: cf.amount * rate })))
  }
  let overallXirr: number | null = null
  if (allCfs.length > 0 && currentValue > 0) {
    const cfs = [...allCfs, { amount: currentValue, date: new Date() }]
    cfs.sort((a, b) => a.date.getTime() - b.date.getTime())
    overallXirr = xirr(cfs)
  }
  return { invested, currentValue, pnl, realizedPnl, hasValue, overallXirr }
}

// ---- Component ----

let _lastHoldingsRefresh = 0

export default function Dashboard() {
  const { user } = useAuth()
  const isMasterAdmin = user?.is_master_admin ?? false

  const [myId, setMyId]       = useState(() => {
    try { return localStorage.getItem('sch_uid') ?? '' } catch { return '' }
  })
  const [members, setMembers] = useState<Member[]>(() => {
    if (!isMasterAdmin) return []
    try { return readTTL<Member[]>('sch_members', 30 * 60 * 1000) ?? [] } catch { return [] }
  })
  const [viewMode, setViewMode] = useState<string>(isMasterAdmin ? 'family' : 'me')
  const [userData, setUserData] = useState<Record<string, UserData>>(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      if (!uid || uid !== user?.id) return {}
      const memberList = isMasterAdmin
        ? (readTTL<Member[]>('sch_members', 30 * 60 * 1000) ?? [])
        : []
      const allUids = [uid, ...memberList.map((m: Member) => m.id)]
      const caches = allUids.map(u => ({ uid: u, cache: readHoldingsCache(u) }))
      if (!caches.every(x => x.cache !== null)) return {}
      const fromCache: Record<string, UserData> = {}
      for (const { uid: u, cache } of caches) {
        const holdings  = cache!.holdings as Holding[]
        const allLots   = cache!.lots as (Lot & { holding_id: string })[]
        const allValues = cache!.values as (HoldingValue & { holding_id: string })[]
        const prices    = readTTL<PriceStatus[]>(`sch_pr_${u}`, 2 * 60 * 1000) ?? []
        fromCache[u] = { holdings, allLots, allValues, prices, pairs: buildPairs(holdings, allLots, allValues) }
      }
      return fromCache
    } catch (err) { console.warn('[Dashboard] userData init failed:', err); return {} }
  })
  const [fxRates, setFxRates] = useState<Record<string, number>>(() => {
    try { return readTTL<Record<string, number>>('sch_fxrates', 2 * 60 * 1000) ?? {} } catch { return {} }
  })
  const [baseCurrency, setBaseCurrency] = useState(() => {
    try { return readTTL<string>('sch_basecurrency', 2 * 60 * 1000) ?? 'INR' } catch { return 'INR' }
  })
  const [loading, setLoading] = useState(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      if (!uid || uid !== user?.id) return true
      const memberList = isMasterAdmin
        ? (readTTL<Member[]>('sch_members', 30 * 60 * 1000) ?? [])
        : []
      const allUids = [uid, ...memberList.map((m: Member) => m.id)]
      return !allUids.every(u => readHoldingsCache(u) !== null)
    } catch { return true }
  })
  const [error, setError]     = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function init() {
      const uid = user!.id

      // Clear stale cache from a different user's session
      const storedUid = localStorage.getItem('sch_uid')
      if (storedUid && storedUid !== uid) {
        try { Object.keys(localStorage).filter(k => k.startsWith('sch_')).forEach(k => localStorage.removeItem(k)) } catch {}
      }

      // Step 1: Bootstrap members / assets from TTL cache or API
      const cachedMembers = isMasterAdmin ? readTTL<Member[]>('sch_members', 30 * 60 * 1000) : null
      const cachedAssets  = readTTL<{ currency: string }[]>('sch_assets', 30 * 60 * 1000)

      let memberList: Member[]
      let assetList: { currency: string }[]

      if (isMasterAdmin && cachedMembers && cachedAssets) {
        memberList = cachedMembers
        assetList  = cachedAssets
      } else if (!isMasterAdmin && cachedAssets) {
        memberList = []
        assetList  = cachedAssets
      } else {
        if (isMasterAdmin) {
          const [membersRes, assetsRes] = await Promise.all([
            api.get('/connections/members'),
            api.get('/assets'),
          ])
          if (cancelled) return
          memberList = membersRes.data.members as Member[]
          assetList  = assetsRes.data.assets as { currency: string }[]
          writeTTL('sch_members', memberList)
        } else {
          const assetsRes = await api.get('/assets')
          if (cancelled) return
          memberList = []
          assetList  = assetsRes.data.assets as { currency: string }[]
        }
        writeTTL('sch_assets', assetList)
        try { localStorage.setItem('sch_uid', uid) } catch {}
      }

      if (!cancelled) { setMyId(uid); setMembers(memberList) }

      const allUids = [uid, ...memberList.map(m => m.id)]
      const catalogCurrencies = [...new Set(assetList.map(a => a.currency))].join(',')

      // Step 2: Serve from cache immediately if all users have cached holdings
      const caches = allUids.map(u => ({ uid: u, cache: readHoldingsCache(u) }))
      const hasCache = caches.every(x => x.cache !== null)
      if (hasCache) {
        const [fxRes, ...priceResults] = await Promise.all([
          catalogCurrencies
            ? api.get(`/fx/rates?currencies=${catalogCurrencies}`)
            : Promise.resolve({ data: { base_currency: 'INR', rates: {} } }),
          ...allUids.map(u => api.get(`/assets/prices?forUserId=${u}`)),
        ])
        if (cancelled) return
        const freshRates = fxRes.data.rates ?? {}
        const freshBase  = fxRes.data.base_currency ?? 'INR'
        writeTTL('sch_fxrates', freshRates)
        writeTTL('sch_basecurrency', freshBase)
        setFxRates(freshRates)
        setBaseCurrency(freshBase)
        setUserData(prev => {
          const updated = { ...prev }
          allUids.forEach((u, i) => {
            const prices = priceResults[i].data.prices as PriceStatus[]
            writeTTL(`sch_pr_${u}`, prices)
            if (updated[u]) {
              updated[u] = { ...updated[u], prices }
            } else {
              // This user was absent from the initial cache-seeded state because
              // sch_members had expired on a cold boot, so the initial useState
              // only knew about self. Build a full entry from the (present)
              // holdings cache so the member's holdings AND prices both land in
              // state - otherwise the member contributes Invested but no Current
              // Value, understating family totals until a remount.
              const cache = caches[i].cache!
              const holdings  = cache.holdings as Holding[]
              const allLots   = cache.lots as (Lot & { holding_id: string })[]
              const allValues = cache.values as (HoldingValue & { holding_id: string })[]
              updated[u] = { holdings, allLots, allValues, prices, pairs: buildPairs(holdings, allLots, allValues) }
            }
          })
          return updated
        })

        // Refresh holdings silently - rate-limited to once per 5 minutes
        if (Date.now() - _lastHoldingsRefresh > 5 * 60 * 1000) {
          _lastHoldingsRefresh = Date.now()
          setTimeout(async () => {
            try {
              const fresh = await Promise.all(allUids.map(async u => {
                const param = `?forUserId=${u}`
                const [holdRes, lotsRes, valsRes] = await Promise.all([
                  api.get(`/holdings${param}`),
                  api.get(`/holdings/lots/bulk${param}`),
                  api.get(`/holdings/values/bulk${param}`),
                ])
                const holdings  = holdRes.data.holdings as Holding[]
                const allLots   = lotsRes.data.lots as (Lot & { holding_id: string })[]
                const allValues = valsRes.data.values as (HoldingValue & { holding_id: string })[]
                writeHoldingsCache(u, { holdings, lots: allLots, values: allValues })
                return { uid: u, holdings, allLots, allValues, pairs: buildPairs(holdings, allLots, allValues) }
              }))
              if (cancelled) return
              setUserData(prev => {
                const updated = { ...prev }
                for (const { uid: u, holdings, allLots, allValues, pairs } of fresh) {
                  updated[u] = { ...updated[u], holdings, allLots, allValues, pairs }
                }
                return updated
              })
            } catch {}
          }, 0)
        }
      } else {
        const [fxRes, ...results] = await Promise.all([
          catalogCurrencies
            ? api.get(`/fx/rates?currencies=${catalogCurrencies}`)
            : Promise.resolve({ data: { base_currency: 'INR', rates: {} } }),
          ...allUids.map(async u => {
            const param = `?forUserId=${u}`
            const [holdRes, lotsRes, valsRes, pricesRes] = await Promise.all([
              api.get(`/holdings${param}`),
              api.get(`/holdings/lots/bulk${param}`),
              api.get(`/holdings/values/bulk${param}`),
              api.get(`/assets/prices${param}`),
            ])
            const holdings  = holdRes.data.holdings as Holding[]
            const allLots   = lotsRes.data.lots as (Lot & { holding_id: string })[]
            const allValues = valsRes.data.values as (HoldingValue & { holding_id: string })[]
            writeHoldingsCache(u, { holdings, lots: allLots, values: allValues })
            const prices  = pricesRes.data.prices as PriceStatus[]
            return { uid: u, holdings, allLots, allValues, prices, pairs: buildPairs(holdings, allLots, allValues) }
          }),
        ])
        if (cancelled) return
        const newUserData: Record<string, UserData> = {}
        for (const { uid: u, holdings, allLots, allValues, prices, pairs } of results) {
          newUserData[u] = { holdings, allLots, allValues, prices, pairs }
        }
        setUserData(newUserData)
        setFxRates(fxRes.data.rates ?? {})
        setBaseCurrency(fxRes.data.base_currency ?? 'INR')
        setLoading(false)
      }
    }

    init().catch(e => { if (!cancelled) setError((e as Error).message ?? 'Failed to load') })
    return () => { cancelled = true }
  }, [])

  const selectedUid = useMemo(() => {
    if (viewMode === 'family') return null
    return viewMode === 'me' ? myId : viewMode
  }, [viewMode, myId])

  // All family members' metrics combined
  const familyMetrics = useMemo(() => {
    return Object.values(userData).flatMap(ud => buildMetrics(ud.holdings, ud.pairs, ud.prices))
  }, [userData])

  // Selected member's metrics
  const selectedMetrics = useMemo(() => {
    if (!selectedUid) return []
    const ud = userData[selectedUid]
    if (!ud) return []
    return buildMetrics(ud.holdings, ud.pairs, ud.prices)
  }, [userData, selectedUid])

  const familySummary    = useMemo(() => buildCatSummary(familyMetrics), [familyMetrics])
  const familyAggregate  = useMemo(() => buildAggregate(familySummary, fxRates, baseCurrency), [familySummary, fxRates, baseCurrency])
  const selectedSummary  = useMemo(() => buildCatSummary(selectedMetrics), [selectedMetrics])
  const selectedAggregate = useMemo(() => buildAggregate(selectedSummary, fxRates, baseCurrency), [selectedSummary, fxRates, baseCurrency])

  const displaySummary   = viewMode === 'family' ? familySummary   : selectedSummary
  const displayAggregate = viewMode === 'family' ? familyAggregate : selectedAggregate

  const categoryKeys = useMemo(() =>
    CATEGORY_ORDER.filter(k => displaySummary[k])
      .concat(Object.keys(displaySummary).filter(k => !CATEGORY_ORDER.includes(k))),
    [displaySummary]
  )

  // Recent transactions for selected member (or all family)
  const recentTxs = useMemo(() => {
    const uds = viewMode === 'family'
      ? Object.values(userData)
      : (selectedUid && userData[selectedUid] ? [userData[selectedUid]] : [])
    interface TxItem { date: string; assetName: string; type: 'buy' | 'sell'; qty: number; priceMajor: number; currency: string; dec: number; dataType: string | null; realizedPnl: number | null }
    const items: TxItem[] = []
    for (const ud of uds) {
      for (const h of ud.holdings) {
        const lots = ud.allLots.filter(l => l.holding_id === h.id)
        const dec = h.currency_decimals; const divisor = 10 ** dec
        for (const l of lots) {
          let realizedPnl: number | null = null
          if (l.transaction_type === 'sell' && l.cost_basis_minor != null) {
            const proceeds = parseFloat(l.quantity) * parseFloat(l.price_per_unit)
            realizedPnl = (proceeds - parseFloat(l.cost_basis_minor)) / divisor
          }
          items.push({
            date: l.transaction_date.slice(0, 10),
            assetName: h.display_name, type: l.transaction_type,
            qty: parseFloat(l.quantity),
            priceMajor: parseFloat(l.price_per_unit) / divisor,
            currency: h.currency, dec, dataType: h.data_type, realizedPnl,
          })
        }
      }
    }
    items.sort((a, b) => b.date > a.date ? 1 : b.date < a.date ? -1 : 0)
    return items.slice(0, 15)
  }, [userData, selectedUid, viewMode])

  const selectedLabel = useMemo(() => {
    if (viewMode === 'family') return 'Family'
    if (viewMode === 'me') return user?.name ?? 'Me'
    return members.find(m => m.id === viewMode)?.name ?? 'Member'
  }, [viewMode, user, members])

  if (loading && Object.keys(userData).length === 0) return <PageLoader />
  if (error) return <div style={{ padding: 40, color: '#E05555' }}>{error}</div>

  const baseDec = 2

  return (
    <div style={S.page} className="dash-page">
      <style>{css}</style>

      {/* ---- Hero strip ---- */}
      <div style={S.heroCard}>
        <div style={S.heroLabel}>{selectedLabel}</div>
        {displayAggregate.invested > 0 ? (
          <>
            <div className="dash-hero-value">
              {baseCurrency} {fmtMajor(
                displayAggregate.hasValue ? displayAggregate.currentValue : displayAggregate.invested,
                baseDec
              )}
              {!displayAggregate.hasValue && (
                <span style={{ fontSize: 13, fontWeight: 400, color: '#4A4F5E', marginLeft: 10 }}>invested</span>
              )}
            </div>
            <div style={S.heroStats}>
              <div style={S.heroStat}>
                <span style={S.heroStatLabel}>Invested</span>
                <span style={S.heroStatVal}>{baseCurrency} {fmtMajor(displayAggregate.invested, baseDec)}</span>
              </div>
              {displayAggregate.hasValue && displayAggregate.invested > 0 && (
                <div style={S.heroStat}>
                  <span style={S.heroStatLabel}>P&amp;L</span>
                  <span style={{ ...S.heroStatVal, color: pnlColor(displayAggregate.pnl) }}>
                    {pnlSign(displayAggregate.pnl)}{baseCurrency} {fmtMajor(Math.abs(displayAggregate.pnl), baseDec)}
                    {' '}
                    <span style={{ fontSize: 12 }}>({pnlSign(displayAggregate.pnl)}{Math.abs((displayAggregate.pnl / displayAggregate.invested) * 100).toFixed(1)}%)</span>
                  </span>
                </div>
              )}
              {displayAggregate.realizedPnl !== null && (
                <div style={S.heroStat}>
                  <span style={S.heroStatLabel}>Realized P&amp;L</span>
                  <span style={{ ...S.heroStatVal, color: pnlColor(displayAggregate.realizedPnl) }}>
                    {pnlSign(displayAggregate.realizedPnl)}{baseCurrency} {fmtMajor(Math.abs(displayAggregate.realizedPnl), baseDec)}
                  </span>
                </div>
              )}
              {displayAggregate.overallXirr !== null && (
                <div style={S.heroStat}>
                  <span style={S.heroStatLabel}>XIRR</span>
                  <span style={{ ...S.heroStatVal, color: pnlColor(displayAggregate.overallXirr) }}>
                    {pnlSign(displayAggregate.overallXirr)}{(Math.abs(displayAggregate.overallXirr) * 100).toFixed(1)}%
                  </span>
                </div>
              )}
            </div>
          </>
        ) : (
          <div style={{ color: '#4A4F5E', fontSize: 14 }}>Loading...</div>
        )}
      </div>

      {/* ---- Member selector (master admin only) ---- */}
      {isMasterAdmin && members.length > 0 && (
        <div style={S.memberBar}>
          {[
            { key: 'family', label: 'Family' },
            { key: 'me', label: userData[myId]?.holdings[0]?.owner_label ?? 'Me' },
            ...members.map(m => ({ key: m.id, label: m.name })),
          ].map(v => (
            <button key={v.key} style={{ ...S.memberBtn, ...(viewMode === v.key ? S.memberBtnOn : {}) }} onClick={() => setViewMode(v.key)}>
              {v.label}
            </button>
          ))}
        </div>
      )}

      {/* ---- Category breakdown ---- */}
      {categoryKeys.length > 0 && (
        <div style={S.section}>
          <div style={S.sectionHeader}>{selectedLabel}</div>
          <div style={S.catList}>
                {categoryKeys.map(key => {
                  const s = displaySummary[key]
                  const label = CATEGORY_LABEL[key] ?? humanize(key)
                  const dec = s.decimals
                  const rate = s.currency !== baseCurrency ? (fxRates[s.currency] ?? null) : null
                  const catValueInBase = s.hasValue
                    ? (rate !== null ? s.currentValue * rate : s.currentValue)
                    : (rate !== null && rate > 0 ? s.invested * rate : s.invested)
                  const allocDenom = displayAggregate.hasValue
                    ? displayAggregate.currentValue
                    : displayAggregate.invested
                  const allocPct = allocDenom > 0
                    ? (catValueInBase / allocDenom) * 100
                    : null
                  return (
                    <div key={key} style={S.catRow}>
                      <div style={S.catLabel}>{label}</div>
                      <div style={S.catStats}>
                        {key === 'bank_balance' ? (
                          s.hasValue && (
                            <div style={S.catStat}>
                              <div style={S.statLabel}>Balance</div>
                              <div style={S.statValue}>{rate ? `${baseCurrency} ${fmtMajor(s.currentValue * rate, baseDec)}` : `${s.currency} ${fmtMajor(s.currentValue, dec)}`}</div>
                              <div style={S.statSub}>current balance</div>
                            </div>
                          )
                        ) : (
                          <>
                            <div style={S.catStat}>
                              <div style={S.statLabel}>Invested</div>
                              <div style={S.statValue}>{s.currency} {fmtMajor(s.invested, dec)}</div>
                              <div style={S.statSub}>cost basis</div>
                            </div>
                            {s.hasValue && (
                              <div style={S.catStat}>
                                <div style={S.statLabel}>Current Value</div>
                                <div style={S.statValue}>{s.currency} {fmtMajor(s.currentValue, dec)}</div>
                                <div style={S.statSub}>at market price</div>
                              </div>
                            )}
                            {s.hasValue && s.invested > 0 && (
                              <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(s.pnl)}30`, paddingLeft: 16 }}>
                                <div style={S.statLabel}>P&amp;L</div>
                                <div style={{ ...S.statValue, color: pnlColor(s.pnl) }}>
                                  {pnlSign(s.pnl)}{s.currency} {fmtMajor(Math.abs(s.pnl), dec)}
                                </div>
                                <div style={{ ...S.statSub, color: pnlColor(s.pnl) }}>
                                  {pnlSign(s.pnl)}{Math.abs((s.pnl / s.invested) * 100).toFixed(2)}%
                                </div>
                              </div>
                            )}
                            {s.realizedPnl !== null && (
                              <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(s.realizedPnl)}30`, paddingLeft: 16 }}>
                                <div style={S.statLabel}>Realized P&amp;L</div>
                                <div style={{ ...S.statValue, color: pnlColor(s.realizedPnl) }}>
                                  {pnlSign(s.realizedPnl)}{s.currency} {fmtMajor(Math.abs(s.realizedPnl), dec)}
                                </div>
                                <div style={S.statSub}>locked in</div>
                              </div>
                            )}
                            {s.portfolioXirr !== null && (
                              <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(s.portfolioXirr)}30`, paddingLeft: 16 }}>
                                <div style={S.statLabel}>XIRR</div>
                                <div style={{ ...S.statValue, color: pnlColor(s.portfolioXirr) }}>
                                  {pnlSign(s.portfolioXirr)}{(Math.abs(s.portfolioXirr) * 100).toFixed(1)}%
                                </div>
                                <div style={S.statSub}>annualized</div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                      {rate && (
                        <div style={S.catBase}>
                          <div style={S.catBaseLabel}>in {baseCurrency}</div>
                          {key === 'bank_balance' ? (
                            s.hasValue && (
                              <div style={S.catBaseRow}>
                                <span style={S.catBaseSub}>Balance</span>
                                <span style={S.catBaseVal}>{fmtMajor(s.currentValue * rate, baseDec)}</span>
                              </div>
                            )
                          ) : (
                            <>
                              <div style={S.catBaseRow}>
                                <span style={S.catBaseSub}>Invested</span>
                                <span style={S.catBaseVal}>{fmtMajor(s.invested * rate, baseDec)}</span>
                              </div>
                              {s.hasValue && (
                                <div style={S.catBaseRow}>
                                  <span style={S.catBaseSub}>Current</span>
                                  <span style={S.catBaseVal}>{fmtMajor(s.currentValue * rate, baseDec)}</span>
                                </div>
                              )}
                              {s.hasValue && s.invested > 0 && (
                                <div style={S.catBaseRow}>
                                  <span style={S.catBaseSub}>P&amp;L</span>
                                  <span style={{ ...S.catBaseVal, color: pnlColor(s.pnl) }}>
                                    {pnlSign(s.pnl)}{fmtMajor(Math.abs(s.pnl) * rate, baseDec)}
                                  </span>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}
                      {allocPct !== null && (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', minWidth: 72, gap: 6 }}>
                          <div style={{ fontSize: 18, fontWeight: 700, color: '#E8E8E8', fontFamily: 'monospace', letterSpacing: '-0.5px' }}>{allocPct.toFixed(1)}%</div>
                          <div style={{ width: 72, height: 4, borderRadius: 2, background: '#1E2836', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.min(allocPct, 100)}%`, height: '100%', background: CATEGORY_COLORS[key] ?? '#9B86BD', borderRadius: 2 }} />
                          </div>
                          <div style={{ fontSize: 10, color: '#4A4F5E', textTransform: 'uppercase', letterSpacing: 0.5 }}>of portfolio</div>
                        </div>
                      )}
                    </div>
                  )
                })}

                {/* Aggregate total row */}
                {categoryKeys.length > 1 && displayAggregate.invested > 0 && (
                  <div style={{ ...S.catRow, background: '#0D1117', border: '1px solid #2A3440' }}>
                    <div style={{ ...S.catLabel, color: '#C9973A' }}>Total</div>
                    <div style={S.catStats}>
                      <div style={S.catStat}>
                        <div style={S.statLabel}>Invested</div>
                        <div style={S.statValue}>{baseCurrency} {fmtMajor(displayAggregate.invested, baseDec)}</div>
                        <div style={S.statSub}>all categories</div>
                      </div>
                      {displayAggregate.hasValue && (
                        <div style={S.catStat}>
                          <div style={S.statLabel}>Current Value</div>
                          <div style={S.statValue}>{baseCurrency} {fmtMajor(displayAggregate.currentValue, baseDec)}</div>
                          <div style={S.statSub}>at market price</div>
                        </div>
                      )}
                      {displayAggregate.hasValue && displayAggregate.invested > 0 && (
                        <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(displayAggregate.pnl)}30`, paddingLeft: 16 }}>
                          <div style={S.statLabel}>P&amp;L</div>
                          <div style={{ ...S.statValue, color: pnlColor(displayAggregate.pnl) }}>
                            {pnlSign(displayAggregate.pnl)}{baseCurrency} {fmtMajor(Math.abs(displayAggregate.pnl), baseDec)}
                          </div>
                          <div style={{ ...S.statSub, color: pnlColor(displayAggregate.pnl) }}>
                            {pnlSign(displayAggregate.pnl)}{Math.abs((displayAggregate.pnl / displayAggregate.invested) * 100).toFixed(1)}%
                          </div>
                        </div>
                      )}
                      {displayAggregate.overallXirr !== null && (
                        <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(displayAggregate.overallXirr)}30`, paddingLeft: 16 }}>
                          <div style={S.statLabel}>XIRR</div>
                          <div style={{ ...S.statValue, color: pnlColor(displayAggregate.overallXirr) }}>
                            {pnlSign(displayAggregate.overallXirr)}{(Math.abs(displayAggregate.overallXirr) * 100).toFixed(1)}%
                          </div>
                          <div style={S.statSub}>annualized</div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
          </div>
        </div>
      )}

      {/* ---- Recent transactions ---- */}
      {recentTxs.length > 0 && (
        <div style={S.section}>
          <div style={S.sectionHeader}>Recent Transactions</div>
          <div style={S.txList}>
            {recentTxs.map((tx, i) => {
              const isBank = tx.dataType === 'bank_balance'
              const typeLabel = isBank ? (tx.type === 'buy' ? 'Deposit' : 'Withdrawal') : (tx.type === 'buy' ? 'Buy' : 'Sell')
              const typeColor = tx.type === 'buy' ? '#3CB371' : '#E05555'
              const total = tx.qty * tx.priceMajor
              return (
                <div key={i} className="dash-tx-row">
                  <div className="dash-tx-line1">
                    <span className="dash-tx-name">{tx.assetName}</span>
                    <span className="dash-tx-amount">{tx.currency} {fmtMajor(total, tx.dec)}</span>
                  </div>
                  <div className="dash-tx-line2">
                    <span className="dash-tx-date">{fmtDisplayDate(tx.date)}</span>
                    <span className="dash-tx-type" style={{ color: typeColor }}>{typeLabel}</span>
                    {!isBank && (
                      <span className="dash-tx-detail">
                        {fmtQty(tx.qty)} &times; {tx.currency} {fmtMajor(tx.priceMajor, tx.dec)}
                      </span>
                    )}
                    {tx.realizedPnl !== null && (
                      <span className="dash-tx-pnl" style={{ color: pnlColor(tx.realizedPnl) }}>
                        P&amp;L {pnlSign(tx.realizedPnl)}{tx.currency} {fmtMajor(Math.abs(tx.realizedPnl), tx.dec)}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

    </div>
  )
}

// ---- Styles ----

const S = {
  page: { width: '100%', boxSizing: 'border-box' as const, color: '#E8EAF0' },

  heroCard: { background: '#161C26', border: '1px solid #1E2836', borderRadius: 12, padding: '20px 24px', marginBottom: 20 },
  heroLabel: { fontSize: 11, fontWeight: 600, color: '#6B7A90', letterSpacing: '0.08em', textTransform: 'uppercase' as const, marginBottom: 6 },
  heroStats: { display: 'flex', flexWrap: 'wrap' as const, gap: '12px 28px' },
  heroStat: { display: 'flex', flexDirection: 'column' as const, gap: 2 },
  heroStatLabel: { fontSize: 11, color: '#6B7A90' },
  heroStatVal: { fontSize: 14, fontWeight: 500, color: '#E8EAF0' },

  memberBar: { display: 'flex', flexWrap: 'wrap' as const, gap: 6, marginBottom: 20 },
  memberBtn: { background: 'none', border: '1px solid #1E2836', borderRadius: 20, padding: '0 16px', fontSize: 13, color: '#6B7A90', cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.15s', minHeight: 44, display: 'flex' as const, alignItems: 'center' as const },
  memberBtnOn: { background: 'rgba(201,151,58,0.1)', borderColor: '#C9973A', color: '#C9973A' },

  section: { marginBottom: 24 },
  sectionHeader: { fontSize: 12, fontWeight: 600, color: '#6B7A90', letterSpacing: '0.07em', textTransform: 'uppercase' as const, marginBottom: 10 },

  catList: { display: 'flex', flexDirection: 'column' as const, gap: 8 },
  catRow:  { background: '#161C26', border: '1px solid #1E2836', borderRadius: 10, padding: '14px 18px', display: 'flex', alignItems: 'flex-start', gap: 24, flexWrap: 'wrap' as const },
  catLabel:{ fontSize: 11, fontWeight: 600, color: '#C9973A', textTransform: 'uppercase' as const, letterSpacing: 0.6, minWidth: 130, paddingTop: 4 },
  catStats:{ display: 'flex', gap: 28, flexWrap: 'wrap' as const, flex: 1 },
  catStat: { paddingLeft: 0 } as const,
  catBase: { borderLeft: '1px solid #1E2836', paddingLeft: 20, display: 'flex', flexDirection: 'column' as const, gap: 5, minWidth: 160 },
  catBaseLabel: { fontSize: 10, fontWeight: 600, color: '#4A4F5E', textTransform: 'uppercase' as const, letterSpacing: 0.5, marginBottom: 2 },
  catBaseRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  catBaseSub: { fontSize: 11, color: '#4A4F5E' },
  catBaseVal: { fontSize: 13, fontWeight: 600, color: '#B0B8C8', fontFamily: 'monospace' },
  statLabel: { fontSize: 11, color: '#4A4F5E', fontWeight: 500, textTransform: 'uppercase' as const, letterSpacing: 0.5, marginBottom: 6 },
  statValue: { fontSize: 16, fontWeight: 600, color: '#E8E8E8', fontFamily: 'monospace', letterSpacing: '-0.5px' },
  statSub:   { fontSize: 11, color: '#4A4F5E', marginTop: 4 },

  txList: { background: '#161C26', border: '1px solid #1E2836', borderRadius: 10, overflow: 'hidden' as const },
}

const css = `
  .dash-page { padding: 28px 24px 48px; }

  .dash-hero-value { font-size: 28px; font-weight: 700; color: #F4F4F0; letter-spacing: -0.5px; margin-bottom: 14px; }


  .dash-tx-row { padding: 10px 16px; border-bottom: 1px solid #1E2836; }
  .dash-tx-line1 { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 4px; }
  .dash-tx-line2 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .dash-tx-name   { font-size: 13px; color: #E8EAF0; font-weight: 500; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dash-tx-amount { font-size: 13px; font-weight: 500; color: #E8EAF0; white-space: nowrap; flex-shrink: 0; }
  .dash-tx-date   { font-size: 11px; color: #6B7A90; white-space: nowrap; }
  .dash-tx-type   { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; white-space: nowrap; }
  .dash-tx-detail { font-size: 11px; color: #6B7A90; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dash-tx-pnl    { font-size: 11px; font-weight: 500; margin-left: auto; white-space: nowrap; }

  @media (max-width: 768px) {
    .dash-page { padding: 16px 16px 80px; }
    .dash-hero-value { font-size: 22px; }
    .dash-tx-row { padding: 10px 12px; }
    .dash-tx-detail { display: none; }
  }
`
