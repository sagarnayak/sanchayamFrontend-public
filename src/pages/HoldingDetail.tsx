import PageLoader from '../components/PageLoader'
import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import api from '../lib/api'
import { readHoldingsCache } from '../lib/holdingsCache'
import { humanize, fmtQty, fmtMajor, fmtDisplayDate } from '../lib/format'
import { netQtyHeld } from '../lib/finance'
import SearchSelect from '../components/SearchSelect'
import DatePicker from '../components/DatePicker'

interface Holding {
  id: string; display_name: string; custom_name: string | null
  unit_label: string | null; currency: string; unit_type: string
  update_mode: string; cost_basis_mode: string; symbol: string | null
  data_type: string; status: string; tags: string[]; remarks: string | null
  currency_decimals: number
}
interface Lot {
  id: string; transaction_type: 'buy' | 'sell'; quantity: string
  remaining_quantity: string | null; price_per_unit: string
  transaction_date: string; notes: string | null
}
interface HoldingValue {
  id: string; value: string; recorded_at: string; notes: string | null
}

const BLANK_LOT = { transaction_type: 'buy', quantity: '', price_per_unit: '', transaction_date: '', notes: '' }
const BLANK_VAL = { value: '', recorded_at: '', notes: '' }

function formatMinorUnits(minor: string, decimals: number): string {
  const n = BigInt(Math.round(parseFloat(minor)))
  if (decimals === 0) return n.toLocaleString('en-IN')
  const factor = 10n ** BigInt(decimals)
  const whole = n / factor
  const frac = n % factor
  return `${whole.toLocaleString('en-IN')}.${frac.toString().padStart(decimals, '0')}`
}

function formatQty(qty: string | null): string {
  if (qty === null || qty === undefined) return '-'
  const n = parseFloat(qty)
  return n % 1 === 0
    ? n.toLocaleString('en-IN')
    : parseFloat(n.toFixed(8)).toLocaleString('en-IN', { maximumFractionDigits: 8 })
}

function toMinorUnits(value: string, decimals: number): string {
  const factor = 10 ** decimals
  return Math.round(parseFloat(value) * factor).toString()
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

const STATUS_COLOR: Record<string, string> = { active: '#3CB371', exited: '#C9973A', archived: '#4A4F5E' }

export default function HoldingDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [holding, setHolding] = useState<Holding | null>(() => {
    const uid = localStorage.getItem('sch_uid')
    if (!uid || !id) return null
    const c = readHoldingsCache(uid)
    return c ? ((c.holdings as Holding[]).find(h => h.id === id) ?? null) : null
  })
  const [lots, setLots] = useState<Lot[]>(() => {
    const uid = localStorage.getItem('sch_uid')
    if (!uid || !id) return []
    const c = readHoldingsCache(uid)
    return c ? (c.lots as (Lot & { holding_id: string })[]).filter(l => l.holding_id === id) : []
  })
  const [values, setValues] = useState<HoldingValue[]>(() => {
    const uid = localStorage.getItem('sch_uid')
    if (!uid || !id) return []
    const c = readHoldingsCache(uid)
    return c ? (c.values as (HoldingValue & { holding_id: string })[]).filter(v => v.holding_id === id) : []
  })
  const [loading, setLoading] = useState(() => {
    const uid = localStorage.getItem('sch_uid')
    if (!uid || !id) return true
    const c = readHoldingsCache(uid)
    return !(c && (c.holdings as Holding[]).some(h => h.id === id))
  })
  const [error, setError] = useState<string | null>(null)

  const [lotForm, setLotForm]         = useState({ ...BLANK_LOT })
  const [lotError, setLotError]       = useState<string | null>(null)
  const [savingLot, setSavingLot]     = useState(false)
  const [showLotForm, setShowLotForm] = useState(false)

  const [valForm, setValForm]         = useState({ ...BLANK_VAL })
  const [valError, setValError]       = useState<string | null>(null)
  const [savingVal, setSavingVal]     = useState(false)
  const [showValForm, setShowValForm] = useState(false)

  const [seedForm, setSeedForm]         = useState({ target_balance: '', date: '', notes: '' })
  const [seedError, setSeedError]       = useState<string | null>(null)
  const [savingSeed, setSavingSeed]     = useState(false)
  const [showSeedForm, setShowSeedForm] = useState(false)

  useEffect(() => {
    if (!id) return
    const hadCache = holding !== null
    Promise.all([
      api.get(`/holdings/${id}`),
      api.get(`/holdings/${id}/lots`),
      api.get(`/holdings/${id}/values`),
    ]).then(([h, l, v]) => {
      setHolding(h.data.holding)
      setLots(l.data.lots)
      setValues(v.data.values)
    }).catch(() => {
      if (!hadCache) setError('Failed to load holding')
    }).finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  async function submitLot(e: React.FormEvent) {
    e.preventDefault()
    if (!holding) return
    setLotError(null)
    setSavingLot(true)
    try {
      const isSingle = holding.unit_type === 'single'
      const quantity = isSingle ? '1' : lotForm.quantity
      const priceMinor = toMinorUnits(lotForm.price_per_unit, holding.currency_decimals)

      const res = await api.post(`/holdings/${id}/lots`, {
        transaction_type: lotForm.transaction_type,
        quantity,
        price_per_unit: priceMinor,
        transaction_date: lotForm.transaction_date,
        notes: lotForm.notes || undefined,
      })

      const fresh = await api.get(`/holdings/${id}/lots`)
      setLots(fresh.data.lots)

      if (res.data.exited) {
        const h = await api.get(`/holdings/${id}`)
        setHolding(h.data.holding)
      }

      setLotForm({ ...BLANK_LOT })
      setShowLotForm(false)
    } catch (err: any) {
      setLotError(err?.response?.data?.error ?? 'Failed to record lot')
    } finally {
      setSavingLot(false)
    }
  }

  async function submitValue(e: React.FormEvent) {
    e.preventDefault()
    if (!holding) return
    setValError(null)
    setSavingVal(true)
    try {
      const valueMinor = toMinorUnits(valForm.value, holding.currency_decimals)
      await api.post(`/holdings/${id}/values`, {
        value: valueMinor,
        recorded_at: valForm.recorded_at || undefined,
        notes: valForm.notes || undefined,
      })
      const fresh = await api.get(`/holdings/${id}/values`)
      setValues(fresh.data.values)
      setValForm({ ...BLANK_VAL })
      setShowValForm(false)
    } catch (err: any) {
      setValError(err?.response?.data?.error ?? 'Failed to record value')
    } finally {
      setSavingVal(false)
    }
  }

  async function submitSeed(e: React.FormEvent) {
    e.preventDefault()
    setSeedError(null)
    setSavingSeed(true)
    try {
      await api.post(`/holdings/${id}/seed-balance`, {
        target_balance: parseFloat(seedForm.target_balance),
        date: seedForm.date,
        notes: seedForm.notes || undefined,
      })
      const fresh = await api.get(`/holdings/${id}/lots`)
      setLots(fresh.data.lots)
      setSeedForm({ target_balance: '', date: '', notes: '' })
      setShowSeedForm(false)
    } catch (err: any) {
      setSeedError(err?.response?.data?.error ?? 'Failed to set balance')
    } finally {
      setSavingSeed(false)
    }
  }

  if (loading) return <PageLoader />
  if (error || !holding) return <div style={S.empty}>{error ?? 'Holding not found'}</div>

  const isFixed       = holding.cost_basis_mode === 'fixed'
  const isManual      = holding.update_mode === 'manual'
  const isFloating    = holding.cost_basis_mode === 'floating'
  const isSingle      = holding.unit_type === 'single'
  const isBankBalance = holding.data_type === 'bank_balance'
  const dec           = holding.currency_decimals

  // Buys minus sells rather than the sum of buy-lot remainders. FIFO floors remainders at
  // zero, so an over-sold holding would otherwise report a flat 0 instead of the deficit.
  //
  // Uses the shared helper rather than a local reduce. The previous version rounded every
  // lot to a whole number before summing, so any holding with fractional quantities read
  // differently here than on the Holdings list.
  const netQty = netQtyHeld(lots)

  // Bank balances are money and format like money; everything else is a unit count.
  const netQtyLabel = isBankBalance ? fmtMajor(netQty, dec) : fmtQty(netQty)

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <button style={S.back} onClick={() => navigate('/holdings')}>← Holdings</button>
        <h1 style={S.heading}>{holding.display_name}</h1>
        <div style={S.meta}>
          <span>{holding.currency}</span>
          <span style={S.dot} />
          <span>{humanize(holding.unit_type)}</span>
          {holding.unit_label && <><span style={S.dot} /><span>per {holding.unit_label}</span></>}
          <span style={S.dot} />
          <span>{humanize(holding.update_mode)}</span>
          <span style={S.dot} />
          <span style={{ color: STATUS_COLOR[holding.status] ?? '#4A4F5E' }}>{humanize(holding.status)}</span>
        </div>
        {holding.remarks && <p style={S.remarks}>{holding.remarks}</p>}
      </div>

      {/* Transactions - fixed cost basis assets */}
      {isFixed && (
        <div style={S.section}>
          <div style={S.sectionHeader}>
            <div>
              <div style={S.sectionTitle}>Transactions</div>
              {!isSingle && (
                <div style={S.sectionSub}>
                  {isBankBalance
                    ? `Current balance: ${holding.currency} ${netQtyLabel}`
                    : `Net position: ${netQtyLabel} ${holding.unit_label ?? 'units'}`}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {isBankBalance && (
                <button style={S.btnPrimary} onClick={() => { setShowSeedForm(s => !s); setSeedError(null); setShowLotForm(false) }}>
                  {showSeedForm ? 'Cancel' : 'Set Balance'}
                </button>
              )}
              <button style={S.btnSecondary} onClick={() => { setShowLotForm(s => !s); setLotError(null); setShowSeedForm(false) }}>
                {showLotForm ? 'Cancel' : '+ Record'}
              </button>
            </div>
          </div>

          {showSeedForm && isBankBalance && (
            <form onSubmit={submitSeed} style={S.form}>
              <div style={{ fontSize: 12, color: '#6B7A90', marginBottom: 14 }}>
                Current balance: <strong style={{ color: '#E8E8E8' }}>{holding.currency} {netQtyLabel}</strong>
              </div>
              <div style={S.formGrid}>
                <label style={S.label}>
                  Set balance to ({holding.currency})
                  <input style={S.input} type="number" step="1" min="0"
                    value={seedForm.target_balance}
                    onChange={e => setSeedForm(f => ({ ...f, target_balance: e.target.value }))}
                    required placeholder="e.g. 4000" autoFocus />
                </label>
                <label style={S.label}>
                  As of date
                  <DatePicker
                    value={seedForm.date}
                    onChange={v => setSeedForm(f => ({ ...f, date: v }))}
                    required
                  />
                </label>
                <label style={S.label}>
                  Notes <span style={{ color: '#4A4F5E', fontWeight: 400 }}>(optional)</span>
                  <input style={S.input} value={seedForm.notes}
                    onChange={e => setSeedForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="e.g. grocery spree, misc" />
                </label>
              </div>
              {seedError && <div style={S.formError}>{seedError}</div>}
              <div style={{ marginTop: 14 }}>
                <button type="submit" style={S.btnPrimary} disabled={savingSeed}>
                  {savingSeed ? 'Saving...' : 'Set Balance'}
                </button>
              </div>
            </form>
          )}

          {showLotForm && (
            <form onSubmit={submitLot} style={S.form}>
              <div style={S.formGrid}>
                <label style={S.label}>
                  Type
                  <SearchSelect
                    value={lotForm.transaction_type}
                    onChange={v => setLotForm(f => ({ ...f, transaction_type: v as 'buy' | 'sell' }))}
                    options={[{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell' }]}
                  />
                </label>

                {!isSingle && (
                  <label style={S.label}>
                    Quantity{holding.unit_label ? ` (${holding.unit_label})` : ''}
                    <input style={S.input} type="number" step="any" min="0"
                      value={lotForm.quantity}
                      onChange={e => setLotForm(f => ({ ...f, quantity: e.target.value }))}
                      required placeholder="e.g. 10" />
                  </label>
                )}

                <label style={S.label}>
                  {isSingle ? `Value (${holding.currency})` : `Price per ${holding.unit_label ?? 'unit'} (${holding.currency})`}
                  <input style={S.input} type="number" step="any" min="0"
                    value={lotForm.price_per_unit}
                    onChange={e => setLotForm(f => ({ ...f, price_per_unit: e.target.value }))}
                    required placeholder={`e.g. ${dec === 0 ? '1500' : '1500.00'}`} />
                </label>

                <label style={S.label}>
                  Date
                  <DatePicker
                    value={lotForm.transaction_date}
                    onChange={v => setLotForm(f => ({ ...f, transaction_date: v }))}
                    required
                  />
                </label>

                <label style={S.label}>
                  Notes <span style={{ color: '#4A4F5E', fontWeight: 400 }}>(optional)</span>
                  <input style={S.input} value={lotForm.notes}
                    onChange={e => setLotForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="Broker, folio, etc." />
                </label>
              </div>
              {lotError && <div style={S.formError}>{lotError}</div>}
              <div style={{ marginTop: 14 }}>
                <button type="submit" style={S.btnPrimary} disabled={savingLot}>
                  {savingLot ? 'Saving...' : 'Record'}
                </button>
              </div>
            </form>
          )}

          {lots.length === 0 ? (
            <div style={S.emptyInner}>No transactions yet.</div>
          ) : (
            <div style={S.tableWrap}>
              <table style={S.table}>
                <thead>
                  <tr>
                    {['Date', 'Type', ...(!isSingle ? ['Qty', 'Remaining'] : []), 'Price', 'Notes'].map(h => (
                      <th key={h} style={S.th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lots.map(l => (
                    <tr key={l.id} style={S.tr}>
                      <td style={{ ...S.td, whiteSpace: 'nowrap' }}>{fmtDisplayDate(l.transaction_date)}</td>
                      <td style={S.td}>
                        <span style={{ color: l.transaction_type === 'buy' ? '#3CB371' : '#E05555', fontWeight: 600, fontSize: 12 }}>
                          {l.transaction_type.toUpperCase()}
                        </span>
                      </td>
                      {!isSingle && <td style={{ ...S.td, fontFamily: 'monospace' }}>{formatQty(l.quantity)}</td>}
                      {!isSingle && (
                        <td style={{ ...S.td, fontFamily: 'monospace', color: l.transaction_type === 'sell' ? '#4A4F5E' : '#B0B8C8' }}>
                          {l.transaction_type === 'sell' ? '-' : formatQty(l.remaining_quantity)}
                        </td>
                      )}
                      <td style={{ ...S.td, fontFamily: 'monospace' }}>
                        {holding.currency} {formatMinorUnits(l.price_per_unit, dec)}
                      </td>
                      <td style={{ ...S.td, ...S.muted }}>{l.notes ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Value history - manual assets (not bank_balance which uses lots) */}
      {isManual && !isBankBalance && (
        <div style={S.section}>
          <div style={S.sectionHeader}>
            <div>
              <div style={S.sectionTitle}>{isFloating ? 'Balance History' : 'Value History'}</div>
              {values.length > 0 && (
                <div style={S.sectionSub}>
                  Current: {holding.currency} {formatMinorUnits(values[0].value, dec)} as of {timeAgo(values[0].recorded_at)}
                </div>
              )}
            </div>
            <button style={S.btnPrimary} onClick={() => { setShowValForm(s => !s); setValError(null) }}>
              {showValForm ? 'Cancel' : '+ Update Value'}
            </button>
          </div>

          {showValForm && (
            <form onSubmit={submitValue} style={S.form}>
              <div style={S.formGrid}>
                <label style={S.label}>
                  {isFloating ? 'Current Balance' : 'Current Value'} ({holding.currency})
                  <input style={S.input} type="number" step="any" min="0"
                    value={valForm.value}
                    onChange={e => setValForm(f => ({ ...f, value: e.target.value }))}
                    required placeholder="e.g. 250000.00" />
                </label>
                <label style={S.label}>
                  As of <span style={{ color: '#4A4F5E', fontWeight: 400 }}>(defaults to now)</span>
                  <DatePicker
                    value={valForm.recorded_at}
                    onChange={v => setValForm(f => ({ ...f, recorded_at: v }))}
                    placeholder="Today"
                  />
                </label>
                <label style={S.label}>
                  Notes <span style={{ color: '#4A4F5E', fontWeight: 400 }}>(optional)</span>
                  <input style={S.input} value={valForm.notes}
                    onChange={e => setValForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="Source, reason, etc." />
                </label>
              </div>
              {valError && <div style={S.formError}>{valError}</div>}
              <div style={{ marginTop: 14 }}>
                <button type="submit" style={S.btnPrimary} disabled={savingVal}>
                  {savingVal ? 'Saving...' : 'Save Value'}
                </button>
              </div>
            </form>
          )}

          {values.length === 0 ? (
            <div style={S.emptyInner}>No value entries yet.</div>
          ) : (
            <div style={S.tableWrap}>
              <table style={S.table}>
                <thead>
                  <tr>
                    {['Date', 'Value', 'Notes', 'Recorded'].map(h => (
                      <th key={h} style={S.th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {values.map((v, i) => (
                    <tr key={v.id} style={S.tr}>
                      <td style={S.td}>{new Date(v.recorded_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</td>
                      <td style={{ ...S.td, fontFamily: 'monospace', color: i === 0 ? '#E8E8E8' : '#B0B8C8', fontWeight: i === 0 ? 600 : 400 }}>
                        {holding.currency} {formatMinorUnits(v.value, dec)}
                      </td>
                      <td style={{ ...S.td, ...S.muted }}>{v.notes ?? '-'}</td>
                      <td style={{ ...S.td, ...S.muted }}>{timeAgo(v.recorded_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page:          { padding: '32px 24px', width: '100%', boxSizing: 'border-box' },
  pageHeader:    { marginBottom: 28 },
  back:          { background: 'none', border: 'none', color: '#6B7A90', fontSize: 12, cursor: 'pointer', padding: '0 0 8px', fontFamily: 'inherit', display: 'block' },
  heading:       { fontSize: 22, fontWeight: 600, color: '#E8E8E8', margin: '0 0 6px' },
  meta:          { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#6B7A90', flexWrap: 'wrap' },
  remarks:       { fontSize: 13, color: '#4A4F5E', margin: '8px 0 0' },
  dot:           { width: 3, height: 3, borderRadius: '50%', background: '#2A3444', display: 'inline-block', flexShrink: 0 },
  section:       { background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, padding: 24, marginBottom: 20 },
  sectionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, gap: 16, flexWrap: 'wrap' },
  sectionTitle:  { fontSize: 12, fontWeight: 600, color: '#6B7A90', textTransform: 'uppercase', letterSpacing: 0.6 },
  sectionSub:    { fontSize: 12, color: '#4A4F5E', marginTop: 4 },
  tableWrap:     { overflowX: 'auto', width: '100%' },
  table:         { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 480 },
  th:            { textAlign: 'left', color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '6px 12px', borderBottom: '1px solid #1E2733', whiteSpace: 'nowrap' },
  tr:            { borderBottom: '1px solid #111820' },
  td:            { padding: '10px 12px', color: '#B0B8C8', verticalAlign: 'middle', whiteSpace: 'nowrap' },
  muted:         { color: '#4A4F5E', fontSize: 12 },
  emptyInner:    { color: '#4A4F5E', fontSize: 13, paddingTop: 12 },
  form:          { marginBottom: 24 },
  formGrid:      { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 16, alignItems: 'end' },
  label:         { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: '#6B7A90', fontWeight: 500 },
  input:         { background: '#0D1117', border: '1px solid #1E2733', borderRadius: 6, color: '#E8E8E8', fontSize: 13, padding: '8px 10px', fontFamily: 'inherit', outline: 'none' },
  formError:     { color: '#E05555', fontSize: 12, marginTop: 8 },
  btnPrimary:    { background: '#C9973A', border: 'none', borderRadius: 6, color: '#0D1117', fontSize: 13, fontWeight: 600, padding: '8px 18px', cursor: 'pointer', fontFamily: 'inherit' },
  btnSecondary:  { background: 'transparent', border: '1px solid #1E2733', borderRadius: 6, color: '#B0B8C8', fontSize: 13, fontWeight: 500, padding: '8px 18px', cursor: 'pointer', fontFamily: 'inherit' },
  empty:         { padding: 40, color: '#6B7A90', fontSize: 13 },
}
