import PageLoader from '../components/PageLoader'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../lib/api'
import { cachedGet } from '../lib/apiCache'
import { readHoldingsCache, writeHoldingsCache, readTTL, writeTTL } from '../lib/holdingsCache'
import { humanize, fmtMoney, fmtMajor, fmtQty, fmtDisplayDate } from '../lib/format'
import { xirr, netQtyHeld } from '../lib/finance'
import SearchSelect from '../components/SearchSelect'
import DatePicker from '../components/DatePicker'

interface Holding {
  id: string; asset_id: string; user_id: string; owner_label: string; display_name: string
  custom_name: string | null; unit_label: string | null
  currency: string; unit_type: string; update_mode: string
  cost_basis_mode: string; symbol: string | null; data_type: string | null
  locked_unit_cost: number | null
  status: string; tags: string[]; remarks: string | null
  currency_decimals: number; created_at: string
}
interface Asset {
  id: string; name: string; currency: string
  unit_type: string; update_mode: string; cost_basis_mode: string
  symbol: string | null; data_type: string | null
  locked_unit_cost: number | null
}
interface PriceStatus {
  asset_id: string; name: string; symbol: string; data_type: string
  price: string | null; recorded_at: string | null
  is_stale: boolean; status: 'pending' | 'stale' | 'fresh'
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
interface PositionMetrics {
  holdingId: string
  assetId: string
  assetName: string
  symbol: string | null
  currency: string
  decimals: number
  dataType: string
  updateMode: string
  qtyHeld: number
  avgBuyMajor: number
  currentPriceMajor: number | null
  priceStatus: 'fresh' | 'stale' | 'pending' | 'manual'
  costBasisMajor: number
  currentValueMajor: number | null
  unrealizedPnl: number | null
  unrealizedPnlPct: number | null
  realizedPnl: number | null
  xirrVal: number | null
  rawCashFlows: Array<{ amount: number; date: Date }> | null
}

// Unified flat row for the ledger
interface TxRow {
  key: string; sortDate: string; displayDate: string
  holdingId: string; ownerId: string; assetName: string; currency: string
  holdingStatus: string; unitType: string
  type: 'buy' | 'sell' | 'value'
  qty: number | null; remaining: number | null
  amount: string; notes: string | null; dec: number
  realizedPnlMajor: number | null
}

const STATUS_COLOR: Record<string, string> = { active: '#3CB371', exited: '#C9973A', archived: '#4A4F5E' }
const TYPE_COLOR: Record<string, string>   = { buy: '#3CB371', sell: '#E05555', value: '#7EA8F8' }

const CATEGORY_ORDER = ['equity_india', 'mutual_fund_india', 'equity_us', 'crypto', 'bank_balance']
const CATEGORY_COLORS: Record<string, string> = {
  equity_india: '#C9973A', equity_us: '#7EA8F8', crypto: '#E07840',
  mutual_fund_india: '#3CB371', other: '#9B86BD',
}
const CATEGORY_LABEL: Record<string, string> = {
  equity_india: 'Equity India',
  mutual_fund_india: 'Mutual Funds India',
  equity_us: 'Equity US',
  crypto: 'Crypto',
  bank_balance: 'Bank Balances',
}

function toMinor(v: string, dec: number) { return Math.round(parseFloat(v) * 10 ** dec).toString() }


function pnlColor(v: number): string { return v > 0 ? '#3CB371' : v < 0 ? '#E05555' : '#6B7A90' }
function pnlSign(v: number): string  { return v > 0 ? '+' : '' }


type PairData = [Lot[], HoldingValue[]]

function buildPairs(hs: Holding[], lotRows: (Lot & { holding_id: string })[], valRows: (HoldingValue & { holding_id: string })[]): PairData[] {
  const lotMap = new Map<string, Lot[]>()
  const valMap = new Map<string, HoldingValue[]>()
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

function buildRowsFromPairs(hs: Holding[], pairs: PairData[]): TxRow[] {
  const rows: TxRow[] = []
  hs.forEach((h, i) => {
    const [lots, values] = pairs[i]
    for (const l of lots) {
      let realizedPnlMajor: number | null = null
      if (l.transaction_type === 'sell' && l.cost_basis_minor != null) {
        const divisor = 10 ** h.currency_decimals
        const proceeds = parseFloat(l.quantity) * parseFloat(l.price_per_unit)
        realizedPnlMajor = (proceeds - parseFloat(l.cost_basis_minor)) / divisor
      }
      rows.push({
        key: l.id, sortDate: l.transaction_date,
        displayDate: fmtDisplayDate(l.transaction_date),
        holdingId: h.id, ownerId: h.owner_label, assetName: h.display_name,
        currency: h.currency, holdingStatus: h.status, unitType: h.unit_type,
        type: l.transaction_type,
        qty: parseFloat(l.quantity),
        remaining: l.transaction_type === 'buy' ? parseFloat(l.remaining_quantity ?? '0') : null,
        amount: l.price_per_unit, notes: l.notes, dec: h.currency_decimals,
        realizedPnlMajor,
      })
    }
    for (const v of values) {
      rows.push({
        key: v.id, sortDate: v.recorded_at.slice(0, 10),
        displayDate: fmtDisplayDate(v.recorded_at),
        holdingId: h.id, ownerId: h.owner_label, assetName: h.display_name,
        currency: h.currency, holdingStatus: h.status, unitType: h.unit_type,
        type: 'value', qty: null, remaining: null,
        amount: v.value, notes: v.notes, dec: h.currency_decimals,
        realizedPnlMajor: null,
      })
    }
  })
  rows.sort((a, b) => b.sortDate > a.sortDate ? 1 : b.sortDate < a.sortDate ? -1 : 0)
  return rows
}

function buildMetrics(hs: Holding[], pairs: PairData[], prices: PriceStatus[]): PositionMetrics[] {
  return hs.map((h, i) => {
    const [lots, values] = pairs[i]
    const dec = h.currency_decimals
    const divisor = 10 ** dec

    // Current price (api-mode only)
    let currentPriceMajor: number | null = null
    let priceStatus: PositionMetrics['priceStatus'] = 'manual'

    if (h.update_mode === 'api') {
      const ps = prices.find(p => p.asset_id === h.asset_id)
      priceStatus = ps?.status ?? 'pending'
      currentPriceMajor = ps?.price ? parseFloat(ps.price) : null
    }

    // Open buy lots for cost basis
    const openBuys = lots.filter(l => l.transaction_type === 'buy' && parseFloat(l.remaining_quantity ?? '0') > 0)
    let costBasisMinor = 0
    for (const lot of openBuys) {
      const rem = parseFloat(lot.remaining_quantity ?? '0')
      const price = parseFloat(lot.price_per_unit)
      costBasisMinor += rem * price
    }
    // Buys minus sells, so an over-sold holding reads negative instead of clamping to zero.
    const qtyHeld = netQtyHeld(lots)
    const costBasisMajor = costBasisMinor / divisor
    const avgBuyMajor = qtyHeld > 0 ? (costBasisMinor / qtyHeld) / divisor : 0

    // Current value
    let currentValueMajor: number | null = null
    if (h.update_mode === 'api' && currentPriceMajor !== null && qtyHeld !== 0) {
      currentValueMajor = qtyHeld * currentPriceMajor
    } else if (h.locked_unit_cost !== null && qtyHeld !== 0) {
      // price is locked (e.g. bank_balance: 1 unit = 1 major currency unit)
      currentValueMajor = qtyHeld * h.locked_unit_cost
    } else if (h.update_mode === 'manual' && values.length > 0) {
      currentValueMajor = parseFloat(values[0].value) / divisor
    }

    // P&L (unrealized, open positions only)
    let unrealizedPnl: number | null = null
    let unrealizedPnlPct: number | null = null
    if (h.update_mode === 'api' && currentValueMajor !== null && costBasisMajor > 0) {
      unrealizedPnl = currentValueMajor - costBasisMajor
      unrealizedPnlPct = (unrealizedPnl / costBasisMajor) * 100
    }

    // Realized P&L: sum across all sell lots that have a cost_basis_minor
    const sells = lots.filter(l => l.transaction_type === 'sell' && l.cost_basis_minor != null)
    let realizedPnl: number | null = sells.length > 0 ? 0 : null
    for (const sell of sells) {
      const proceeds = parseFloat(sell.quantity) * parseFloat(sell.price_per_unit)
      const cost = parseFloat(sell.cost_basis_minor!)
      realizedPnl! += (proceeds - cost) / divisor
    }

    // Raw cash flows (buy/sell only, no terminal) for per-holding and portfolio XIRR
    let rawCashFlows: Array<{ amount: number; date: Date }> | null = null
    let xirrVal: number | null = null
    if (h.update_mode === 'api' && currentPriceMajor !== null && qtyHeld > 0 && lots.length > 0) {
      rawCashFlows = lots.map(l => {
        const qty = parseFloat(l.quantity)
        const priceMajor = parseFloat(l.price_per_unit) / divisor
        const amount = qty * priceMajor
        const date = new Date(l.transaction_date.slice(0, 10))
        return { amount: l.transaction_type === 'buy' ? -amount : +amount, date }
      })
      const cfs = [...rawCashFlows, { amount: qtyHeld * currentPriceMajor, date: new Date() }]
      cfs.sort((a, b) => a.date.getTime() - b.date.getTime())
      xirrVal = xirr(cfs)
    }

    return {
      holdingId: h.id,
      assetId: h.asset_id,
      assetName: h.display_name,
      symbol: h.symbol,
      currency: h.currency,
      decimals: dec,
      dataType: h.data_type ?? 'other',
      updateMode: h.update_mode,
      qtyHeld,
      avgBuyMajor,
      currentPriceMajor,
      priceStatus,
      costBasisMajor,
      currentValueMajor,
      unrealizedPnl,
      unrealizedPnlPct,
      realizedPnl,
      xirrVal,
      rawCashFlows,
    }
  })
}

interface Member { id: string; name: string; access_level: string }


const BLANK_ADD = { asset_id: '', transaction_type: 'buy', quantity: '', price: '', date: '', notes: '' }
const BLANK_VAL = { value: '', date: '', notes: '' }

type Filter = 'all' | 'buy' | 'sell' | 'value' | 'active' | 'exited'
type ViewMode = 'me' | 'all' | string  // string = member user id
type SortCol = 'qtyHeld' | 'avgBuy' | 'marketLatest' | 'invested' | 'currentValue' | 'unrealizedPnl' | 'pnlPct' | 'realizedPnl' | 'xirr'

const POS_PAGE = 10
const TX_STEP  = 50

export default function Holdings() {
  const [myId, setMyId]           = useState<string>('')
  const [members, setMembers]     = useState<Member[]>([])
  const [viewMode, setViewMode]   = useState<ViewMode>('me')

  const [holdings, setHoldings]   = useState<Holding[]>(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      if (!uid) return []
      const c = readHoldingsCache(uid)
      if (!c) return []
      return (c.holdings as Holding[]).map(h => ({ ...h, owner_label: 'Me' }))
    } catch (err) { console.warn('[Holdings] holdings init failed:', err); return [] }
  })
  const [assets, setAssets]       = useState<Asset[]>(() =>
    readTTL<Asset[]>('sch_assets', 30 * 60 * 1000) ?? []
  )
  const [txRows, setTxRows] = useState<TxRow[]>([])
  const [prices, setPrices]       = useState<PriceStatus[]>([])
  const [metrics, setMetrics]     = useState<PositionMetrics[]>(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      if (!uid) return []
      const c = readHoldingsCache(uid)
      if (!c) return []
      const hs = (c.holdings as Holding[]).map(h => ({ ...h, owner_label: 'Me' }))
      const pairs = buildPairs(
        hs,
        c.lots as (Lot & { holding_id: string })[],
        c.values as (HoldingValue & { holding_id: string })[],
      )
      return buildMetrics(hs, pairs, [])
    } catch (err) { console.warn('[Holdings] metrics init failed:', err); return [] }
  })
  const [fxRates, setFxRates]     = useState<Record<string, number>>({})
  const [baseCurrency, setBaseCurrency] = useState<string>('INR')
  const [loading, setLoading]     = useState(() => {
    try {
      const uid = localStorage.getItem('sch_uid')
      return !(uid && readHoldingsCache(uid) !== null)
    } catch (err) { console.warn('[Holdings] loading init failed:', err); return true }
  })
  const [error, setError]         = useState<string | null>(null)
  const [filter, setFilter]       = useState<Filter>('all')
  const [txLimit, setTxLimit]     = useState(0)
  const [posLimit, setPosLimit]   = useState(POS_PAGE)
  const [sortCol, setSortCol]     = useState<SortCol | null>(null)
  const [sortDir, setSortDir]     = useState<'asc' | 'desc'>('desc')

  // Refs for background timer - always current without stale closure issues
  const holdingsRef       = useRef<Holding[]>([])
  const pairsRef          = useRef<PairData[]>([])
  const sentinelRef       = useRef<HTMLDivElement>(null)
  const posLimitRef       = useRef(POS_PAGE)
  const txLimitRef        = useRef(0)
  const activeLengthRef   = useRef(0)
  const filteredLengthRef = useRef(0)

  const [showAdd, setShowAdd]   = useState(false)
  const [addForm, setAddForm]   = useState({ ...BLANK_ADD })
  const [addError, setAddError] = useState<string | null>(null)
  const [adding, setAdding]     = useState(false)
  const [forUser, setForUser]   = useState<{ id: string; label: string }>({ id: '', label: 'Me' })

  const [valModal, setValModal]     = useState<Holding | null>(null)
  const [valForm, setValForm]       = useState({ ...BLANK_VAL })
  const [valError, setValError]     = useState<string | null>(null)
  const [savingVal, setSavingVal]   = useState(false)

  async function loadHoldingsForUsers(userIds: string[], assetList: Asset[], labelMap: Record<string, string>) {
    const catalogCurrencies = [...new Set(assetList.map(a => a.currency))].join(',')

    const getFx = () => catalogCurrencies
      ? cachedGet(`/fx/rates?currencies=${catalogCurrencies}`, 30 * 60 * 1000)
      : Promise.resolve({ data: { base_currency: 'INR', rates: {} } })

    function applyData(
      perUser: Array<{ uid: string; holdings: Holding[]; lots: (Lot & { holding_id: string })[]; values: (HoldingValue & { holding_id: string })[] }>,
      pricesArr: PriceStatus[][],
      fxData: { base_currency: string; rates: Record<string, number> }
    ) {
      const allHs = perUser.flatMap(({ uid, holdings }) =>
        holdings.map(h => ({ ...h, owner_label: labelMap[uid] ?? uid }))
      )
      const allPairs = perUser.flatMap(({ uid, holdings, lots, values }) =>
        buildPairs(
          holdings.map(h => ({ ...h, owner_label: labelMap[uid] ?? uid })),
          lots,
          values,
        )
      )
      const allPs = pricesArr.flat()
      holdingsRef.current = allHs
      pairsRef.current    = allPairs
      setHoldings(allHs)
      setAssets(assetList)
      setPrices(allPs)
      setBaseCurrency(fxData.base_currency)
      setFxRates(fxData.rates)
      setLoading(false)
      setTimeout(() => {
        setTxRows(buildRowsFromPairs(allHs, allPairs))
        setMetrics(buildMetrics(allHs, allPairs, allPs))
      }, 0)
    }

    async function fetchFreshForUser(uid: string) {
      const param = `?forUserId=${uid}`
      const [h, lotsRes, valuesRes] = await Promise.all([
        api.get(`/holdings${param}`),
        api.get(`/holdings/lots/bulk${param}`),
        api.get(`/holdings/values/bulk${param}`),
      ])
      const holdings = h.data.holdings as Holding[]
      const lots     = lotsRes.data.lots as (Lot & { holding_id: string })[]
      const values   = valuesRes.data.values as (HoldingValue & { holding_id: string })[]
      writeHoldingsCache(uid, { holdings, lots, values })
      return { uid, holdings, lots, values }
    }

    const caches = userIds.map(uid => ({ uid, cache: readHoldingsCache(uid) }))
    const hasCache = caches.every(x => x.cache !== null)

    if (hasCache) {
      const [fxRes, pricesArr, perUserFresh] = await Promise.all([
        getFx(),
        Promise.all(userIds.map(uid => api.get(`/assets/prices?forUserId=${uid}`))),
        Promise.all(userIds.map(uid => fetchFreshForUser(uid))),
      ])
      applyData(
        perUserFresh,
        pricesArr.map(r => r.data.prices as PriceStatus[]),
        fxRes.data,
      )
    } else {
      // First ever load - fetch everything, show spinner until done
      const [perUser, fxRes] = await Promise.all([
        Promise.all(userIds.map(async uid => {
          const p = await cachedGet(`/assets/prices?forUserId=${uid}`, 2 * 60 * 1000)
          const fresh = await fetchFreshForUser(uid)
          return { ...fresh, ps: p.data.prices as PriceStatus[] }
        })),
        getFx(),
      ])
      applyData(perUser, perUser.map(u => u.ps), fxRes.data)
    }
  }

  useEffect(() => {
    async function init() {
      const cachedUid     = localStorage.getItem('sch_uid')
      const rawMembers    = readTTL<Member[]>('sch_members', 30 * 60 * 1000)
      // Invalidate if cached members are missing access_level (pre-feature cache)
      const cachedMembers = rawMembers?.every(m => 'access_level' in m) ? rawMembers : null
      const cachedAssets  = readTTL<Asset[]>('sch_assets',  30 * 60 * 1000)

      let uid: string
      let mems: Member[]
      let assetList: Asset[]

      if (cachedUid && cachedMembers && cachedAssets) {
        uid       = cachedUid
        mems      = cachedMembers
        assetList = cachedAssets
        setMyId(uid)
        setMembers(mems)
        // Cache is within TTL - no refresh needed. TTL expiry triggers re-fetch automatically.
      } else {
        const [profileRes, membersRes, assetsRes] = await Promise.all([
          api.get('/auth/me'),
          api.get('/connections/members'),
          api.get('/assets'),
        ])
        uid       = profileRes.data.id as string
        mems      = membersRes.data.members as Member[]
        assetList = assetsRes.data.assets as Asset[]
        try { localStorage.setItem('sch_uid', uid) } catch {}
        writeTTL('sch_members', mems)
        writeTTL('sch_assets',  assetList)
        setMyId(uid)
        setMembers(mems)
        setAssets(assetList)
      }

      await loadHoldingsForUsers([uid], assetList, { [uid]: 'Me' })
    }
    init().catch(() => setError('Failed to load')).finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Re-load when view mode changes
  useEffect(() => {
    if (!myId) return  // not booted yet
    const userIds = viewMode === 'me'
      ? [myId]
      : viewMode === 'all'
        ? [myId, ...members.map(m => m.id)]
        : [viewMode]

    const labelMap: Record<string, string> = {
      [myId]: 'Me',
      ...members.reduce((acc, m) => ({ ...acc, [m.id]: m.name }), {} as Record<string, string>),
    }
    const hasCache = userIds.every(uid => readHoldingsCache(uid) !== null)
    if (!hasCache) setLoading(true)

    const assetList = readTTL<Asset[]>('sch_assets', 30 * 60 * 1000) ?? assets
    loadHoldingsForUsers(userIds, assetList, labelMap)
      .catch(() => setError('Failed to load')).finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode])

  // Background refresh: prices + FX only, fired once after a random 30-40s delay
  useEffect(() => {
    if (!myId) return
    const delay = 30000 + Math.random() * 10000
    const timer = setTimeout(async () => {
      try {
        const userIds = viewMode === 'me'
          ? [myId]
          : viewMode === 'all'
            ? [myId, ...members.map(m => m.id)]
            : [viewMode]
        const catalogCurrencies = [...new Set(assets.map(a => a.currency))].join(',')
        const [freshPricesArr, freshFx] = await Promise.all([
          Promise.all(userIds.map(uid => api.get(`/assets/prices?forUserId=${uid}`))),
          catalogCurrencies
            ? api.get(`/fx/rates?currencies=${catalogCurrencies}`)
            : Promise.resolve({ data: { base_currency: 'INR', rates: {} } }),
        ])
        const allPs = freshPricesArr.flatMap(r => r.data.prices as PriceStatus[])
        setPrices(allPs)
        setBaseCurrency(freshFx.data.base_currency)
        setFxRates(freshFx.data.rates)
        setTimeout(() => {
          if (holdingsRef.current.length > 0 && pairsRef.current.length > 0) {
            setMetrics(buildMetrics(holdingsRef.current, pairsRef.current, allPs))
          }
        }, 0)
      } catch {}
    }, delay)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myId])

  // Cascade fill: after each load, check if sentinel is still in view and load more.
  // IntersectionObserver only fires on state change, not continuously while visible.
  // This effect cascades until the sentinel is pushed below the fold.
  useEffect(() => {
    if (loading) return
    const el = sentinelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.top > window.innerHeight + 300) return
    if (posLimitRef.current < activeLengthRef.current) {
      setPosLimit(n => n + POS_PAGE)
    } else if (txLimitRef.current === 0) {
      setTxLimit(TX_STEP)
    } else if (txLimitRef.current < filteredLengthRef.current) {
      setTxLimit(n => n + TX_STEP)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posLimit, txLimit, loading])

  // IntersectionObserver: fires when user scrolls near the sentinel
  useEffect(() => {
    if (loading) return
    const el = sentinelRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      entries => {
        if (!entries[0].isIntersecting) return
        if (posLimitRef.current < activeLengthRef.current) {
          setPosLimit(n => n + POS_PAGE)
        } else if (txLimitRef.current === 0) {
          setTxLimit(TX_STEP)
        } else if (txLimitRef.current < filteredLengthRef.current) {
          setTxLimit(n => n + TX_STEP)
        }
      },
      { rootMargin: '0px 0px 300px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  const addAsset = assets.find(a => a.id === addForm.asset_id)
  const isSingle   = addAsset?.unit_type === 'single'
  const isManual   = addAsset?.update_mode === 'manual'
  const lockedCost = addAsset?.locked_unit_cost ?? null
  const usesLots   = !isManual || lockedCost !== null
  const existingHolding = holdings.find(h => h.asset_id === addForm.asset_id && h.status === 'active')
  const editMembers = members.filter(m => m.access_level === 'edit')

  async function handleSetBalance() {
    if (!addForm.quantity || !addForm.date) { setAddError('Amount and date are required'); return }
    setAddError(null); setAdding(true)
    const targetId = forUser.id || myId
    const targetLabel = forUser.label
    try {
      let hid: string
      if (targetId === myId && existingHolding) {
        hid = existingHolding.id
      } else {
        try {
          const hRes = await api.post('/holdings', { asset_id: addForm.asset_id, ...(targetId !== myId ? { for_user_id: targetId } : {}) })
          hid = hRes.data.holding.id
        } catch (err: any) {
          if (err?.response?.status === 409 && err?.response?.data?.holding_id) {
            hid = err.response.data.holding_id
          } else { throw err }
        }
      }
      await api.post(`/holdings/${hid}/seed-balance`, {
        target_balance: parseFloat(addForm.quantity),
        date: addForm.date,
        notes: addForm.notes || undefined,
      })
      const [freshH, freshP, freshLots, freshValues] = await Promise.all([
        api.get(`/holdings${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
        api.get(`/assets/prices${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
        api.get(`/holdings/lots/bulk${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
        api.get(`/holdings/values/bulk${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
      ])
      const holdingList = freshH.data.holdings as Holding[]
      const lots        = freshLots.data.lots as (Lot & { holding_id: string })[]
      const values      = freshValues.data.values as (HoldingValue & { holding_id: string })[]
      writeHoldingsCache(targetId, { holdings: holdingList, lots, values })
      const hs    = holdingList.map(h => ({ ...h, owner_label: targetLabel }))
      const ps    = freshP.data.prices as PriceStatus[]
      const pairs = buildPairs(hs, lots, values)
      if (targetId === myId) {
        holdingsRef.current = hs; pairsRef.current = pairs
        setHoldings(hs); setPrices(ps)
        setTxRows(buildRowsFromPairs(hs, pairs))
        setTimeout(() => setMetrics(buildMetrics(hs, pairs, ps)), 0)
      }
      setAddForm({ ...BLANK_ADD }); setShowAdd(false); setForUser({ id: '', label: 'Me' })
      setViewMode(targetId === myId ? 'me' : targetId)
    } catch (err: any) {
      setAddError(err?.response?.data?.error ?? 'Failed to set balance')
    } finally { setAdding(false) }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault(); setAddError(null); setAdding(true)
    const targetId = forUser.id || myId
    const targetLabel = forUser.label
    try {
      let hid: string
      let dec: number

      if (targetId === myId && existingHolding) {
        hid = existingHolding.id
        dec = existingHolding.currency_decimals
      } else {
        try {
          const hRes = await api.post('/holdings', { asset_id: addForm.asset_id, ...(targetId !== myId ? { for_user_id: targetId } : {}) })
          hid = hRes.data.holding.id
        } catch (err: any) {
          if (err?.response?.status === 409 && err?.response?.data?.holding_id) {
            hid = err.response.data.holding_id
          } else { throw err }
        }
        const hDetail = await api.get(`/holdings/${hid}`)
        dec = hDetail.data.holding.currency_decimals
      }

      if (isManual && lockedCost === null) {
        await api.post(`/holdings/${hid}/values`, {
          value: toMinor(addForm.quantity, dec),
          recorded_at: addForm.date || undefined,
          notes: addForm.notes || undefined,
        })
      } else {
        const qty   = isSingle ? '1' : addForm.quantity
        const price = lockedCost !== null ? toMinor(lockedCost.toString(), dec) : toMinor(addForm.price, dec)
        await api.post(`/holdings/${hid}/lots`, {
          transaction_type: addForm.transaction_type,
          quantity: qty,
          price_per_unit: price,
          transaction_date: addForm.date,
          notes: addForm.notes || undefined,
        })
      }

      const [freshH, freshP, freshLots, freshValues] = await Promise.all([
        api.get(`/holdings${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
        api.get(`/assets/prices${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
        api.get(`/holdings/lots/bulk${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
        api.get(`/holdings/values/bulk${targetId !== myId ? `?forUserId=${targetId}` : ''}`),
      ])
      const holdingList = freshH.data.holdings as Holding[]
      const lots        = freshLots.data.lots as (Lot & { holding_id: string })[]
      const values      = freshValues.data.values as (HoldingValue & { holding_id: string })[]
      writeHoldingsCache(targetId, { holdings: holdingList, lots, values })
      const hs   = holdingList.map(h => ({ ...h, owner_label: targetLabel }))
      const ps   = freshP.data.prices as PriceStatus[]
      const pairs = buildPairs(hs, lots, values)
      if (targetId === myId) {
        holdingsRef.current = hs; pairsRef.current = pairs
        setHoldings(hs); setPrices(ps)
        setTxRows(buildRowsFromPairs(hs, pairs))
        setTimeout(() => setMetrics(buildMetrics(hs, pairs, ps)), 0)
      }
      setAddForm({ ...BLANK_ADD }); setShowAdd(false); setForUser({ id: '', label: 'Me' })
      setViewMode(targetId === myId ? 'me' : targetId)
    } catch (err: any) {
      setAddError(err?.response?.data?.error ?? 'Failed to add')
    } finally { setAdding(false) }
  }

  async function submitVal(e: React.FormEvent) {
    e.preventDefault()
    if (!valModal) return
    setValError(null); setSavingVal(true)
    try {
      await api.post(`/holdings/${valModal.id}/values`, {
        value: toMinor(valForm.value, valModal.currency_decimals),
        recorded_at: valForm.date || undefined,
        notes: valForm.notes || undefined,
      })
      const [freshH, freshLots, freshValues] = await Promise.all([
        api.get('/holdings'),
        api.get('/holdings/lots/bulk'),
        api.get('/holdings/values/bulk'),
      ])
      const holdings = freshH.data.holdings as Holding[]
      const lots     = freshLots.data.lots as (Lot & { holding_id: string })[]
      const values   = freshValues.data.values as (HoldingValue & { holding_id: string })[]
      writeHoldingsCache(myId, { holdings, lots, values })
      const hs = holdings.map(h => ({ ...h, owner_label: 'Me' }))
      const pairs = buildPairs(hs, lots, values)
      holdingsRef.current = hs
      pairsRef.current    = pairs
      setHoldings(hs)
      setTxRows(buildRowsFromPairs(hs, pairs))
      setTimeout(() => setMetrics(buildMetrics(hs, pairs, prices)), 0)
      setValModal(null)
    } catch (err: any) {
      setValError(err?.response?.data?.error ?? 'Failed to record')
    } finally { setSavingVal(false) }
  }

  const FILTERS: { key: Filter; label: string }[] = [
    { key: 'all',    label: 'All' },
    { key: 'buy',    label: 'Buys' },
    { key: 'sell',   label: 'Sells' },
    { key: 'value',  label: 'Updates' },
    { key: 'active', label: 'Open Positions' },
    { key: 'exited', label: 'Exited' },
  ]

  const filtered = useMemo(() => txRows.filter(r => {
    if (filter === 'all')    return true
    if (filter === 'active') return r.type === 'buy' && (r.remaining ?? 0) > 0 && r.holdingStatus === 'active'
    if (filter === 'exited') return r.holdingStatus === 'exited'
    return r.type === filter
  }), [txRows, filter])

  const activeMetrics = useMemo(() => {
    const statusMap = new Map(holdings.map(h => [h.id, h.status]))
    return metrics.filter(m => statusMap.get(m.holdingId) === 'active')
  }, [metrics, holdings])

  type CatSummary = { currency: string; decimals: number; invested: number; currentValue: number; pnl: number; realizedPnl: number | null; hasValue: boolean; cashFlows: Array<{ amount: number; date: Date }>; portfolioXirr: number | null }

  const summaryByCategory = useMemo(() => {
    const acc = activeMetrics.reduce((a, m) => {
      const key = m.dataType
      if (!a[key]) a[key] = { currency: m.currency, decimals: m.decimals, invested: 0, currentValue: 0, pnl: 0, realizedPnl: null, hasValue: false, cashFlows: [], portfolioXirr: null }
      a[key].invested += m.costBasisMajor
      if (m.currentValueMajor !== null) { a[key].currentValue += m.currentValueMajor; a[key].hasValue = true }
      if (m.unrealizedPnl !== null) a[key].pnl += m.unrealizedPnl
      if (m.realizedPnl !== null) { a[key].realizedPnl = (a[key].realizedPnl ?? 0) + m.realizedPnl }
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
  }, [activeMetrics])

  const categoryKeys = useMemo(() =>
    CATEGORY_ORDER.filter(k => summaryByCategory[k])
      .concat(Object.keys(summaryByCategory).filter(k => !CATEGORY_ORDER.includes(k))),
    [summaryByCategory]
  )

  const aggregate = useMemo(() => {
    let invested = 0, currentValue = 0, pnl = 0, realizedPnl: number | null = null
    let hasValue = false
    const allCashFlowsBase: Array<{ amount: number; date: Date }> = []
    for (const s of Object.values(summaryByCategory)) {
      const rate = s.currency === baseCurrency ? 1 : (fxRates[s.currency] ?? null)
      if (rate === null) continue
      invested += s.invested * rate
      if (s.hasValue) { currentValue += s.currentValue * rate; hasValue = true }
      pnl += s.pnl * rate
      if (s.realizedPnl !== null) realizedPnl = (realizedPnl ?? 0) + s.realizedPnl * rate
      allCashFlowsBase.push(...s.cashFlows.map(cf => ({ ...cf, amount: cf.amount * rate })))
    }
    let overallXirr: number | null = null
    if (allCashFlowsBase.length > 0 && currentValue > 0) {
      const cfs = [...allCashFlowsBase, { amount: currentValue, date: new Date() }]
      cfs.sort((a, b) => a.date.getTime() - b.date.getTime())
      overallXirr = xirr(cfs)
    }
    return { invested, currentValue, pnl, realizedPnl, hasValue, overallXirr }
  }, [summaryByCategory, fxRates, baseCurrency])

  const sortedMetrics = useMemo(() => {
    if (!sortCol) return activeMetrics
    function val(m: PositionMetrics): number | null {
      switch (sortCol) {
        case 'qtyHeld':       return m.qtyHeld !== 0 ? m.qtyHeld : null
        case 'avgBuy':        return m.avgBuyMajor > 0 ? m.avgBuyMajor : null
        case 'marketLatest':  return m.currentPriceMajor ?? m.currentValueMajor
        case 'invested':      return m.costBasisMajor > 0 ? m.costBasisMajor : null
        case 'currentValue':  return m.currentValueMajor
        case 'unrealizedPnl': return m.unrealizedPnl
        case 'pnlPct':        return m.unrealizedPnlPct
        case 'realizedPnl':   return m.realizedPnl
        case 'xirr':          return m.xirrVal
        default:              return null
      }
    }
    return [...activeMetrics].sort((a, b) => {
      const av = val(a), bv = val(b)
      if (av === null && bv === null) return 0
      if (av === null) return 1
      if (bv === null) return -1
      return sortDir === 'desc' ? bv - av : av - bv
    })
  }, [activeMetrics, sortCol, sortDir])

  // Keep refs in sync for IntersectionObserver (updated every render, before async callbacks)
  posLimitRef.current       = posLimit
  txLimitRef.current        = txLimit
  activeLengthRef.current   = activeMetrics.length
  filteredLengthRef.current = filtered.length

  if (loading) return <PageLoader />
  if (error)   return <div style={S.empty}>{error}</div>

  const showQtyCol = filtered.some(r => r.type !== 'value')
  const showRemCol = filtered.some(r => r.type === 'buy')

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.heading}>Holdings</h1>
          <p style={S.sub}>{holdings.length} positions{txRows.length > 0 ? ` · ${txRows.length} transactions` : ''}</p>
        </div>
        <button style={S.btnGold} onClick={() => { setShowAdd(s => !s); setAddError(null); setForUser({ id: '', label: 'Me' }) }}>
          {showAdd ? 'Cancel' : '+ Record'}
        </button>
      </div>

      {/* View filter: Me / connected members / All */}
      {members.length > 0 && (
        <div style={S.viewBar}>
          {([
            { key: 'me',  label: 'Me' },
            ...members.map(m => ({ key: m.id, label: m.name })),
            { key: 'all', label: 'All' },
          ] as { key: ViewMode; label: string }[]).map(v => (
            <button
              key={v.key}
              style={{ ...S.viewBtn, ...(viewMode === v.key ? S.viewBtnOn : {}) }}
              onClick={() => setViewMode(v.key)}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {showAdd && (
        <div style={S.addBox}>
          <div style={S.addTitle}>Record Transaction</div>
          <form onSubmit={handleAdd}>
            {editMembers.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ ...S.label, marginBottom: 6 }}>Record for</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[{ id: '', label: 'Me' }, ...editMembers.map(m => ({ id: m.id, label: m.name }))].map(u => (
                    <button key={u.id || 'me'} type="button"
                      style={{ ...S.viewBtn, ...(forUser.id === u.id ? S.viewBtnOn : {}) }}
                      onClick={() => setForUser({ id: u.id, label: u.label })}>
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={S.addGrid}>
              <label style={S.label}>
                Asset
                <SearchSelect value={addForm.asset_id}
                  onChange={v => setAddForm(f => ({ ...f, asset_id: v, quantity: '', price: '', transaction_type: 'buy' }))}
                  options={assets.map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                  placeholder="Search asset..." required />
              </label>
              {addAsset && usesLots && (
                <label style={S.label}>
                  Type
                  <SearchSelect value={addForm.transaction_type}
                    onChange={v => setAddForm(f => ({ ...f, transaction_type: v }))}
                    options={lockedCost !== null
                      ? [{ value: 'buy', label: 'Deposit' }, { value: 'sell', label: 'Withdrawal' }]
                      : [{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell' }]
                    } />
                </label>
              )}
              {addAsset && !isSingle && (
                <label style={S.label}>
                  {lockedCost !== null ? 'Amount' : isManual ? 'Value' : 'Quantity'}
                  <input style={S.input} type="number" step="any" min="0.000001" required
                    value={addForm.quantity}
                    placeholder={lockedCost !== null ? 'e.g. 10000.00' : isManual ? 'e.g. 50000.00' : 'e.g. 10'}
                    onChange={e => setAddForm(f => ({ ...f, quantity: e.target.value }))} />
                </label>
              )}
              {addAsset && usesLots && lockedCost === null && (
                <label style={S.label}>
                  Price / unit ({addAsset.currency})
                  <input style={S.input} type="number" step="any" min="0.000001" required
                    value={addForm.price} placeholder="e.g. 2500.00"
                    onChange={e => setAddForm(f => ({ ...f, price: e.target.value }))} />
                </label>
              )}
              {addAsset && (
                <label style={S.label}>
                  Date
                  <DatePicker value={addForm.date}
                    onChange={v => setAddForm(f => ({ ...f, date: v }))}
                    required={usesLots} placeholder={usesLots ? 'Select date' : 'Today'} />
                </label>
              )}
              {addAsset && (
                <label style={S.label}>
                  Notes <span style={S.muted}>(optional)</span>
                  <input style={S.input} value={addForm.notes} placeholder="Broker, folio..."
                    onChange={e => setAddForm(f => ({ ...f, notes: e.target.value }))} />
                </label>
              )}
            </div>
            {addError && <div style={S.err}>{addError}</div>}
            {addAsset && (
              <div style={{ marginTop: 14, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="submit" style={S.btnGold} disabled={adding}>
                  {adding ? 'Saving...' : 'Save'}
                </button>
                {addAsset.data_type === 'bank_balance' && (
                  <button type="button" style={S.btnOutline} disabled={adding} onClick={handleSetBalance}>
                    {adding ? 'Saving...' : 'Set Balance'}
                  </button>
                )}
              </div>
            )}
          </form>
        </div>
      )}


      {/* Summary stats - one row per asset category */}
      {activeMetrics.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
          {categoryKeys.map(key => {
            const s = summaryByCategory[key]
            const label = CATEGORY_LABEL[key] ?? humanize(key)
            const dec = s.decimals
            const rate = s.currency !== baseCurrency ? (fxRates[s.currency] ?? null) : null
            const baseDec = 2
            const catValueInBase = s.hasValue
              ? (rate !== null ? s.currentValue * rate : s.currentValue)
              : 0
            const allocPct = aggregate.currentValue > 0 && s.hasValue
              ? (catValueInBase / aggregate.currentValue) * 100
              : null
            return (
                  <div key={key} style={S.catRow}>
                    <div style={S.catLabel}>{label}</div>
                    <div style={S.catStats}>
                      {key === 'bank_balance' ? (
                        s.hasValue && (
                          <div style={S.catStat}>
                            <div style={S.statLabel}>Balance</div>
                            <div style={S.statValue}>{s.currency} {fmtMajor(s.currentValue, dec)}</div>
                            <div style={S.statSub}>current balance</div>
                          </div>
                        )
                      ) : (
                        <div style={S.catStat}>
                          <div style={S.statLabel}>Invested</div>
                          <div style={S.statValue}>{s.currency} {fmtMajor(s.invested, dec)}</div>
                          <div style={S.statSub}>cost basis</div>
                        </div>
                      )}
                      {key !== 'bank_balance' && s.hasValue && (
                        <div style={S.catStat}>
                          <div style={S.statLabel}>Current Value</div>
                          <div style={S.statValue}>{s.currency} {fmtMajor(s.currentValue, dec)}</div>
                          <div style={S.statSub}>at market price</div>
                        </div>
                      )}
                      {key !== 'bank_balance' && s.hasValue && s.invested > 0 && (
                        <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(s.pnl)}30` }}>
                          <div style={S.statLabel}>Unrealized P&L</div>
                          <div style={{ ...S.statValue, color: pnlColor(s.pnl) }}>
                            {pnlSign(s.pnl)}{s.currency} {fmtMajor(Math.abs(s.pnl), dec)}
                          </div>
                          <div style={{ ...S.statSub, color: pnlColor(s.pnl) }}>
                            {pnlSign(s.pnl)}{Math.abs((s.pnl / s.invested) * 100).toFixed(2)}%
                          </div>
                        </div>
                      )}
                      {key !== 'bank_balance' && s.realizedPnl !== null && (
                        <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(s.realizedPnl)}30` }}>
                          <div style={S.statLabel}>Realized P&L</div>
                          <div style={{ ...S.statValue, color: pnlColor(s.realizedPnl) }}>
                            {pnlSign(s.realizedPnl)}{s.currency} {fmtMajor(Math.abs(s.realizedPnl), dec)}
                          </div>
                          <div style={S.statSub}>locked in</div>
                        </div>
                      )}
                      {key !== 'bank_balance' && s.portfolioXirr !== null && (
                        <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(s.portfolioXirr)}30` }}>
                          <div style={S.statLabel}>XIRR</div>
                          <div style={{ ...S.statValue, color: pnlColor(s.portfolioXirr) }}>
                            {pnlSign(s.portfolioXirr)}{(Math.abs(s.portfolioXirr) * 100).toFixed(1)}%
                          </div>
                          <div style={S.statSub}>annualized</div>
                        </div>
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
                                <span style={S.catBaseSub}>P&L</span>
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
                        <div style={{ width: 72, height: 4, borderRadius: 2, background: '#1E2733', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(allocPct, 100)}%`, height: '100%', background: CATEGORY_COLORS[key] ?? '#9B86BD', borderRadius: 2 }} />
                        </div>
                        <div style={{ fontSize: 10, color: '#4A4F5E', textTransform: 'uppercase', letterSpacing: 0.5 }}>of portfolio</div>
                      </div>
                    )}
                  </div>
            )
          })}

          {/* Aggregate total row - only when there are multiple categories */}
          {categoryKeys.length > 1 && aggregate.invested > 0 && (
            <div style={S.aggRow}>
              <div style={S.aggLabel}>Total</div>
              <div style={S.catStats}>
                <div style={S.catStat}>
                  <div style={S.statLabel}>Invested</div>
                  <div style={S.statValue}>{baseCurrency} {fmtMajor(aggregate.invested, 2)}</div>
                  <div style={S.statSub}>all categories</div>
                </div>
                {aggregate.hasValue && (
                  <div style={S.catStat}>
                    <div style={S.statLabel}>Current Value</div>
                    <div style={S.statValue}>{baseCurrency} {fmtMajor(aggregate.currentValue, 2)}</div>
                    <div style={S.statSub}>at market price</div>
                  </div>
                )}
                {aggregate.hasValue && aggregate.invested > 0 && (
                  <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(aggregate.pnl)}30` }}>
                    <div style={S.statLabel}>Unrealized P&L</div>
                    <div style={{ ...S.statValue, color: pnlColor(aggregate.pnl) }}>
                      {pnlSign(aggregate.pnl)}{baseCurrency} {fmtMajor(Math.abs(aggregate.pnl), 2)}
                    </div>
                    <div style={{ ...S.statSub, color: pnlColor(aggregate.pnl) }}>
                      {pnlSign(aggregate.pnl)}{Math.abs((aggregate.pnl / aggregate.invested) * 100).toFixed(2)}%
                    </div>
                  </div>
                )}
                {aggregate.realizedPnl !== null && (
                  <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(aggregate.realizedPnl)}30` }}>
                    <div style={S.statLabel}>Realized P&L</div>
                    <div style={{ ...S.statValue, color: pnlColor(aggregate.realizedPnl) }}>
                      {pnlSign(aggregate.realizedPnl)}{baseCurrency} {fmtMajor(Math.abs(aggregate.realizedPnl), 2)}
                    </div>
                    <div style={S.statSub}>locked in</div>
                  </div>
                )}
                {aggregate.overallXirr !== null && (
                  <div style={{ ...S.catStat, borderLeft: `2px solid ${pnlColor(aggregate.overallXirr)}30` }}>
                    <div style={S.statLabel}>XIRR</div>
                    <div style={{ ...S.statValue, color: pnlColor(aggregate.overallXirr) }}>
                      {pnlSign(aggregate.overallXirr)}{(Math.abs(aggregate.overallXirr) * 100).toFixed(1)}%
                    </div>
                    <div style={S.statSub}>annualized</div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Positions - Financial Summary */}
      {activeMetrics.length > 0 && (
        <div style={S.section}>
          <div style={S.stripLabel}>Positions</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={S.metricsTable}>
              <thead>
                <tr>
                  {(([
                    { label: 'Asset',           col: null              },
                    ...(viewMode === 'all' ? [{ label: 'Owner', col: null }] : []),
                    { label: 'Qty Held',        col: 'qtyHeld'        },
                    { label: 'Avg Buy',         col: 'avgBuy'         },
                    { label: 'Market / Latest', col: 'marketLatest'   },
                    { label: 'Invested',        col: 'invested'       },
                    { label: 'Current Value',   col: 'currentValue'   },
                    { label: 'Unrealized P&L',  col: 'unrealizedPnl'  },
                    { label: 'P&L %',           col: 'pnlPct'         },
                    { label: 'Realized P&L',    col: 'realizedPnl'    },
                    { label: 'XIRR',            col: 'xirr'           },
                  ] as { label: string; col: SortCol | null }[]).map(({ label, col }) => {
                    const isLeft   = label === 'Asset' || label === 'Owner'
                    const isActive = col !== null && sortCol === col
                    return (
                      <th
                        key={label}
                        style={{
                          ...S.mth,
                          textAlign: isLeft ? 'left' : 'right',
                          cursor: col ? 'pointer' : 'default',
                          userSelect: 'none',
                          color: isActive ? '#C9973A' : undefined,
                          whiteSpace: 'nowrap',
                        }}
                        onClick={col ? () => {
                          if (sortCol === col) setSortDir(d => d === 'desc' ? 'asc' : 'desc')
                          else { setSortCol(col); setSortDir('desc') }
                        } : undefined}
                      >
                        {label}
                        {col && (
                          <span style={{ marginLeft: 4, fontSize: 13, verticalAlign: 'middle', color: isActive ? '#C9973A' : '#3A4556' }}>
                            {isActive ? (sortDir === 'desc' ? '↓' : '↑') : '⇅'}
                          </span>
                        )}
                      </th>
                    )
                  }))}
                </tr>
              </thead>
              <tbody>
                {sortedMetrics.slice(0, posLimit).map(m => {
                  const isApi = m.updateMode === 'api'
                  const hasPnl = m.unrealizedPnl !== null

                  const holding = holdings.find(h => h.id === m.holdingId)
                  const rowLockedCost = holding?.locked_unit_cost ?? null
                  return (
                    <tr key={m.holdingId} style={S.mrow}>
                      {/* Asset */}
                      <td style={{ ...S.mtd, minWidth: 160 }}>
                        <Link
                          to={`/assets/${m.assetId}${viewMode === 'all' ? '?family=true' : viewMode !== 'me' ? `?forUserId=${viewMode}` : ''}`}
                          style={{ fontWeight: 500, color: '#E8E8E8', fontSize: 13, textDecoration: 'none' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#C9973A')}
                          onMouseLeave={e => (e.currentTarget.style.color = '#E8E8E8')}
                        >
                          {m.assetName}
                        </Link>
                        {m.symbol && <div style={{ fontSize: 11, color: '#4A4F5E', fontFamily: 'monospace', marginTop: 2 }}>{m.symbol}</div>}
                        {holding && m.updateMode === 'manual' && rowLockedCost === null && (
                          <button
                            style={S.updateBtn}
                            onClick={() => { setValModal(holding); setValForm({ ...BLANK_VAL }) }}
                          >
                            Update
                          </button>
                        )}
                      </td>

                      {/* Owner - only in All view */}
                      {viewMode === 'all' && (
                        <td style={{ ...S.mtd, color: '#6B7A90', fontSize: 12 }}>
                          {holding?.owner_label ?? '-'}
                        </td>
                      )}

                      {/* Qty Held */}
                      <td style={{ ...S.mtd, textAlign: 'right', fontFamily: 'monospace' }}>
                        {(isApi || (rowLockedCost !== null && m.dataType !== 'bank_balance')) && m.qtyHeld !== 0 ? fmtQty(m.qtyHeld) : <span style={S.dash}>-</span>}
                      </td>

                      {/* Avg Buy */}
                      <td style={{ ...S.mtd, textAlign: 'right', fontFamily: 'monospace' }}>
                        {isApi && m.avgBuyMajor > 0
                          ? <span style={{ color: '#B0B8C8' }}>{fmtMajor(m.avgBuyMajor, m.decimals)}</span>
                          : <span style={S.dash}>-</span>}
                      </td>

                      {/* Market / Latest */}
                      <td style={{ ...S.mtd, textAlign: 'right' }}>
                        {isApi ? (
                          m.currentPriceMajor !== null
                            ? <span style={{ fontFamily: 'monospace', color: '#E8E8E8' }}>
                              {fmtMajor(m.currentPriceMajor, m.decimals)}
                            </span>
                            : <span style={{ fontSize: 11, color: '#6B7A90' }}>Pending</span>
                        ) : (
                          m.currentValueMajor !== null && m.dataType !== 'bank_balance'
                            ? <span style={{ fontFamily: 'monospace', color: '#B0B8C8', fontSize: 11 }}>
                                {m.currency} {fmtMajor(m.currentValueMajor, m.decimals)}
                              </span>
                            : <span style={S.dash}>-</span>
                        )}
                      </td>

                      {/* Invested */}
                      <td style={{ ...S.mtd, textAlign: 'right', fontFamily: 'monospace' }}>
                        {isApi && m.costBasisMajor > 0
                          ? <span style={{ color: '#B0B8C8' }}>{m.currency} {fmtMajor(m.costBasisMajor, m.decimals)}</span>
                          : <span style={S.dash}>-</span>}
                      </td>

                      {/* Current Value */}
                      <td style={{ ...S.mtd, textAlign: 'right', fontFamily: 'monospace' }}>
                        {m.currentValueMajor !== null
                          ? <span style={{ color: '#E8E8E8', fontWeight: 500 }}>
                              {m.currency} {fmtMajor(m.currentValueMajor, m.decimals)}
                            </span>
                          : <span style={S.dash}>-</span>}
                      </td>

                      {/* Unrealized P&L */}
                      <td style={{ ...S.mtd, textAlign: 'right', fontFamily: 'monospace' }}>
                        {hasPnl
                          ? <span style={{ color: pnlColor(m.unrealizedPnl!), fontWeight: 500 }}>
                              {pnlSign(m.unrealizedPnl!)}{m.currency} {fmtMajor(Math.abs(m.unrealizedPnl!), m.decimals)}
                            </span>
                          : <span style={S.dash}>-</span>}
                      </td>

                      {/* P&L % */}
                      <td style={{ ...S.mtd, textAlign: 'right' }}>
                        {m.unrealizedPnlPct !== null
                          ? <span style={{ ...S.pctChip, background: `${pnlColor(m.unrealizedPnlPct)}18`, color: pnlColor(m.unrealizedPnlPct) }}>
                              {pnlSign(m.unrealizedPnlPct)}{Math.abs(m.unrealizedPnlPct).toFixed(2)}%
                            </span>
                          : <span style={S.dash}>-</span>}
                      </td>

                      {/* Realized P&L */}
                      <td style={{ ...S.mtd, textAlign: 'right', fontFamily: 'monospace' }}>
                        {m.realizedPnl !== null
                          ? <span style={{ color: pnlColor(m.realizedPnl), fontWeight: 500 }}>
                              {pnlSign(m.realizedPnl)}{m.currency} {fmtMajor(Math.abs(m.realizedPnl), m.decimals)}
                            </span>
                          : <span style={S.dash}>-</span>}
                      </td>

                      {/* XIRR */}
                      <td style={{ ...S.mtd, textAlign: 'right' }}>
                        {m.xirrVal !== null
                          ? <span style={{ color: pnlColor(m.xirrVal), fontWeight: 500, fontSize: 13 }}>
                              {pnlSign(m.xirrVal)}{(Math.abs(m.xirrVal) * 100).toFixed(1)}%
                              <span style={{ fontSize: 10, color: '#4A4F5E', marginLeft: 3 }}>p.a.</span>
                            </span>
                          : <span style={S.dash}>-</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div style={S.metricNote}>
            Unrealized P&L and XIRR are based on open positions at current market price. Realized P&L shows the locked-in gain/loss on sold units (FIFO).
          </div>
        </div>
      )}

      {/* Transaction Ledger - revealed by infinite scroll once all positions are visible */}
      {txLimit > 0 && (
        <>
          <div style={S.tabs}>
            {FILTERS.map(f => (
              <button key={f.key}
                style={{ ...S.tab, ...(filter === f.key ? S.tabOn : {}) }}
                onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
            <span style={S.tabCount}>{txRows.length > 0 ? `${filtered.length} rows` : 'loading...'}</span>
          </div>

          {txRows.length === 0 && holdings.length > 0 ? (
            <div style={{ ...S.tableWrap, padding: '24px 20px', color: '#2A3444', fontSize: 12 }}>
              Loading transactions...
            </div>
          ) : filtered.length === 0 ? (
            <div style={S.empty}>No transactions found.</div>
          ) : (
            <div style={S.tableWrap}>
              <div style={{ overflowX: 'auto' }}>
                <table style={S.table}>
                  <thead>
                    <tr>
                      <th style={S.th}>Date</th>
                      <th style={S.th}>Asset</th>
                      {viewMode === 'all' && <th style={S.th}>Owner</th>}
                      <th style={S.th}>Type</th>
                      {showQtyCol && <th style={{ ...S.th, textAlign: 'right' }}>Qty</th>}
                      {showRemCol && <th style={{ ...S.th, textAlign: 'right' }}>Remaining</th>}
                      <th style={{ ...S.th, textAlign: 'right' }}>Price / Value</th>
                      <th style={{ ...S.th, textAlign: 'right' }}>Realized P&L</th>
                      <th style={S.th}>Status</th>
                      <th style={S.th}>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, txLimit).map(r => (
                      <tr key={r.key} style={S.row}>
                        <td style={{ ...S.td, color: '#6B7A90', whiteSpace: 'nowrap' }}>{r.displayDate}</td>
                        <td style={{ ...S.td, fontWeight: 500, color: '#E8E8E8', whiteSpace: 'nowrap' }}>{r.assetName}</td>
                        {viewMode === 'all' && (
                          <td style={{ ...S.td, color: '#6B7A90', fontSize: 12, whiteSpace: 'nowrap' }}>
                            {r.ownerId}
                          </td>
                        )}
                        <td style={S.td}>
                          <span style={{ ...S.chip, color: TYPE_COLOR[r.type], background: `${TYPE_COLOR[r.type]}18` }}>
                            {r.type.toUpperCase()}
                          </span>
                        </td>
                        {showQtyCol && (
                          <td style={{ ...S.td, fontFamily: 'monospace', textAlign: 'right' }}>
                            {r.type !== 'value' ? fmtQty(r.qty) : '-'}
                          </td>
                        )}
                        {showRemCol && (
                          <td style={{ ...S.td, fontFamily: 'monospace', textAlign: 'right', color: r.type === 'buy' && r.remaining !== null && r.remaining < (r.qty ?? 0) ? '#C9973A' : '#B0B8C8' }}>
                            {r.type === 'buy' ? fmtQty(r.remaining) : '-'}
                          </td>
                        )}
                        <td style={{ ...S.td, fontFamily: 'monospace', textAlign: 'right', color: '#E8E8E8' }}>
                          {r.currency} {fmtMoney(r.amount, r.dec)}
                        </td>
                        <td style={{ ...S.td, fontFamily: 'monospace', textAlign: 'right' }}>
                          {r.realizedPnlMajor !== null
                            ? <span style={{ color: pnlColor(r.realizedPnlMajor), fontWeight: 500 }}>
                                {pnlSign(r.realizedPnlMajor)}{r.currency} {fmtMajor(Math.abs(r.realizedPnlMajor), r.dec)}
                              </span>
                            : <span style={S.dash}>-</span>}
                        </td>
                        <td style={S.td}>
                          <span style={{ color: STATUS_COLOR[r.holdingStatus] ?? '#4A4F5E', fontSize: 11 }}>
                            {humanize(r.holdingStatus)}
                          </span>
                        </td>
                        <td style={{ ...S.td, color: '#4A4F5E' }}>{r.notes ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Infinite scroll sentinel */}
      <div ref={sentinelRef} style={{ height: 1 }} />

      {/* Value update modal for manual assets */}
      {valModal && (
        <div style={S.overlay} onClick={() => setValModal(null)}>
          <div style={S.modalBox} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <div>
                <div style={S.modalTitle}>Update Value</div>
                <div style={{ fontSize: 12, color: '#4A4F5E', marginTop: 2 }}>{valModal.display_name}</div>
              </div>
              <button style={S.closeBtn} onClick={() => setValModal(null)}>✕</button>
            </div>
            <form onSubmit={submitVal}>
              <div style={S.formGrid}>
                <label style={S.label}>
                  Value ({valModal.currency})
                  <input style={S.input} type="number" step="any" min="0" required
                    value={valForm.value} placeholder="e.g. 250000.00"
                    onChange={e => setValForm(f => ({ ...f, value: e.target.value }))} />
                </label>
                <label style={S.label}>
                  As of <span style={S.muted}>(defaults to now)</span>
                  <DatePicker value={valForm.date}
                    onChange={v => setValForm(f => ({ ...f, date: v }))} placeholder="Today" />
                </label>
                <label style={S.label}>
                  Notes <span style={S.muted}>(optional)</span>
                  <input style={S.input} value={valForm.notes} placeholder="Source, reason..."
                    onChange={e => setValForm(f => ({ ...f, notes: e.target.value }))} />
                </label>
              </div>
              {valError && <div style={S.err}>{valError}</div>}
              <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
                <button type="submit" style={S.btnGold} disabled={savingVal}>
                  {savingVal ? 'Saving...' : 'Save'}
                </button>
                <button type="button" style={S.btnCancel} onClick={() => setValModal(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page:       { padding: '32px 24px', width: '100%', boxSizing: 'border-box' },
  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, gap: 16, flexWrap: 'wrap' },
  viewBar:    { display: 'flex', gap: 6, marginBottom: 20, flexWrap: 'wrap' as const },
  viewBtn:    { background: 'none', border: '1px solid #1E2733', borderRadius: 20, color: '#6B7A90', fontSize: 12, fontWeight: 500, padding: '5px 16px', cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.15s' },
  viewBtnOn:  { background: '#C9973A18', borderColor: '#C9973A', color: '#C9973A', fontWeight: 600 },
  heading:    { fontSize: 22, fontWeight: 600, color: '#E8E8E8', margin: 0 },
  sub:        { fontSize: 13, color: '#4A4F5E', margin: '4px 0 0' },

  addBox:   { background: '#161C26', border: '1px solid #2A3444', borderRadius: 10, padding: 20, marginBottom: 20 },
  addTitle: { fontSize: 11, fontWeight: 600, color: '#6B7A90', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 14 },
  addGrid:  { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 14, alignItems: 'end' },

  catRow:      { background: '#161C26', border: '1px solid #1E2733', borderRadius: 10, padding: '14px 18px', display: 'flex', alignItems: 'flex-start', gap: 24, flexWrap: 'wrap' as const },
  catLabel:    { fontSize: 11, fontWeight: 600, color: '#C9973A', textTransform: 'uppercase' as const, letterSpacing: 0.6, minWidth: 130, paddingTop: 4 },
  aggRow:      { background: '#111820', border: '1px solid #2A3444', borderRadius: 10, padding: '14px 18px', display: 'flex', alignItems: 'flex-start', gap: 24, flexWrap: 'wrap' as const, marginTop: 4 },
  aggLabel:    { fontSize: 11, fontWeight: 700, color: '#E8E8E8', textTransform: 'uppercase' as const, letterSpacing: 0.8, minWidth: 130, paddingTop: 4 },
  catStats:    { display: 'flex', gap: 28, flexWrap: 'wrap' as const, flex: 1 },
  catStat:     { paddingLeft: 0 },
  catBase:     { borderLeft: '1px solid #1E2733', paddingLeft: 20, display: 'flex', flexDirection: 'column' as const, gap: 5, minWidth: 160 },
  catBaseLabel:{ fontSize: 10, fontWeight: 600, color: '#4A4F5E', textTransform: 'uppercase' as const, letterSpacing: 0.5, marginBottom: 2 },
  catBaseRow:  { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  catBaseSub:  { fontSize: 11, color: '#4A4F5E' },
  catBaseVal:  { fontSize: 13, fontWeight: 600, color: '#B0B8C8', fontFamily: 'monospace' },
  statLabel: { fontSize: 11, color: '#4A4F5E', fontWeight: 500, textTransform: 'uppercase' as const, letterSpacing: 0.5, marginBottom: 6 },
  statValue: { fontSize: 16, fontWeight: 600, color: '#E8E8E8', fontFamily: 'monospace', letterSpacing: '-0.5px' },
  statSub:   { fontSize: 11, color: '#4A4F5E', marginTop: 4 },

  section:     { background: '#161C26', border: '1px solid #1E2733', borderRadius: 10, padding: '16px 20px', marginBottom: 16 },
  metricsTable:{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 800 },
  mth:         { color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.4, padding: '6px 12px', borderBottom: '1px solid #1E2733', whiteSpace: 'nowrap' },
  mrow:        { borderBottom: '1px solid #111820' },
  mtd:         { padding: '12px 12px', color: '#B0B8C8', verticalAlign: 'middle' },
  dash:        { color: '#2A3444' } as React.CSSProperties,
  pctChip:     { borderRadius: 4, padding: '2px 7px', fontSize: 12, fontWeight: 600 },
  metricNote:  { fontSize: 11, color: '#2A3444', marginTop: 12, paddingTop: 10, borderTop: '1px solid #111820' },
  showMore:    { width: '100%', padding: '10px', background: 'none', border: 'none', borderTop: '1px solid #1E2733', color: '#4A4F5E', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'center' as const },

  tabs:     { display: 'flex', alignItems: 'center', gap: 4, marginBottom: 12, flexWrap: 'wrap' },
  tab:      { background: 'none', border: '1px solid #1E2733', borderRadius: 6, color: '#6B7A90', fontSize: 12, fontWeight: 500, padding: '4px 12px', cursor: 'pointer', fontFamily: 'inherit' },
  tabOn:    { background: '#1E2733', color: '#E8E8E8', borderColor: '#2A3444' },
  tabCount: { marginLeft: 'auto', fontSize: 12, color: '#4A4F5E' },

  tableWrap: { background: '#161C26', border: '1px solid #1E2733', borderRadius: 10, overflow: 'hidden' },
  table:     { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 600 },
  th:        { textAlign: 'left', color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '10px 16px', borderBottom: '1px solid #1E2733', whiteSpace: 'nowrap' },
  row:       { borderBottom: '1px solid #111820' },
  td:        { padding: '11px 16px', color: '#B0B8C8', verticalAlign: 'middle' },
  chip:      { borderRadius: 4, padding: '2px 8px', fontSize: 11, fontWeight: 600 },
  empty:     { padding: 40, color: '#4A4F5E', fontSize: 13 },

  btnGold:    { background: '#C9973A', border: 'none', borderRadius: 6, color: '#0D1117', fontSize: 13, fontWeight: 600, padding: '8px 18px', cursor: 'pointer', fontFamily: 'inherit' },
  btnOutline: { background: 'transparent', border: '1px solid #C9973A', borderRadius: 6, color: '#C9973A', fontSize: 13, fontWeight: 600, padding: '8px 18px', cursor: 'pointer', fontFamily: 'inherit' },
  updateBtn: { marginTop: 5, background: 'none', border: '1px solid #2A3444', borderRadius: 4, color: '#6B7A90', fontSize: 11, padding: '2px 8px', cursor: 'pointer', fontFamily: 'inherit' },

  overlay:   { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 },
  modalBox:  { background: '#161C26', border: '1px solid #2A3444', borderRadius: 12, padding: 24, width: '100%', maxWidth: 520, boxShadow: '0 16px 48px rgba(0,0,0,0.6)' },
  modalHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 },
  modalTitle:  { fontSize: 15, fontWeight: 600, color: '#E8E8E8' },
  closeBtn:    { background: 'none', border: 'none', color: '#4A4F5E', fontSize: 18, cursor: 'pointer', padding: '0 4px', lineHeight: 1, fontFamily: 'inherit' },

  formGrid:  { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 14, alignItems: 'end' },
  label:     { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: '#6B7A90', fontWeight: 500 },
  input:     { background: '#0D1117', border: '1px solid #1E2733', borderRadius: 6, color: '#E8E8E8', fontSize: 13, padding: '7px 10px', fontFamily: 'inherit', outline: 'none' },
  muted:     { color: '#4A4F5E', fontWeight: 400 },
  err:       { color: '#E05555', fontSize: 12, marginTop: 6 },
  btnCancel: { background: 'none', border: '1px solid #1E2733', borderRadius: 6, color: '#6B7A90', fontSize: 13, padding: '8px 16px', cursor: 'pointer', fontFamily: 'inherit' },
}
