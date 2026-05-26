import PageLoader from '../components/PageLoader'
import { useEffect, useState } from 'react'
import api from '../lib/api'
import { humanize } from '../lib/format'
import ConfirmDialog from '../components/ConfirmDialog'
import SearchSelect from '../components/SearchSelect'
import { readTTL, writeTTL } from '../lib/holdingsCache'

const ASSETS_KEY = 'sch_admin_assets'
const ASSETS_TTL = 5 * 60 * 1000

interface Asset {
  id: string
  name: string
  currency: string
  unit_type: string
  update_mode: string
  update_frequency: string
  data_type: string | null
  symbol: string | null
  cost_basis_mode: string
  locked_unit_cost: number | null
  is_active: boolean
  holding_count: number
  created_at: string
}

interface Currency { code: string; name: string; symbol: string; is_crypto: boolean }

const UNIT_TYPES   = ['whole', 'fractional', 'single']
const UPDATE_MODES = ['manual', 'api']
const COST_MODES   = ['fixed', 'floating']
const DATA_TYPES_API    = ['equity_india', 'equity_us', 'crypto', 'mutual_fund_india']
const DATA_TYPES_MANUAL = ['bank_balance']

const BLANK_FORM = {
  name: '', currency: '', unit_type: 'whole', update_mode: 'manual',
  data_type: '', symbol: '', cost_basis_mode: 'fixed',
  locked_unit_cost: '',
}

function chip(label: string, color: string) {
  const map: Record<string, { bg: string; fg: string }> = {
    gold:  { bg: 'rgba(201,151,58,0.12)',  fg: '#C9973A' },
    green: { bg: 'rgba(60,179,113,0.12)',  fg: '#3CB371' },
    blue:  { bg: 'rgba(88,130,230,0.12)',  fg: '#7EA8F8' },
    gray:  { bg: '#1E2733',                fg: '#6B7A90' },
    red:   { bg: 'rgba(224,85,85,0.12)',   fg: '#E05555' },
  }
  const c = map[color] ?? map.gray
  return (
    <span style={{ ...S.chip, background: c.bg, color: c.fg }}>{label}</span>
  )
}

export default function AdminAssets() {
  const [assets, setAssets]         = useState<Asset[]>(() => {
    const c = readTTL<{ assets: Asset[]; currencies: Currency[] }>(ASSETS_KEY, ASSETS_TTL)
    return c?.assets ?? []
  })
  const [currencies, setCurrencies] = useState<Currency[]>(() => {
    const c = readTTL<{ assets: Asset[]; currencies: Currency[] }>(ASSETS_KEY, ASSETS_TTL)
    return c?.currencies ?? []
  })
  const [loading, setLoading]       = useState(() =>
    readTTL<{ assets: Asset[]; currencies: Currency[] }>(ASSETS_KEY, ASSETS_TTL) === null
  )
  const [error, setError]           = useState<string | null>(null)
  const [filter, setFilter]         = useState<'all' | 'active' | 'inactive'>('all')
  const [showForm, setShowForm]     = useState(false)
  const [form, setForm]             = useState({ ...BLANK_FORM })
  const [formError, setFormError]   = useState<string | null>(null)
  const [saving, setSaving]         = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [showInfo, setShowInfo]     = useState(false)

  useEffect(() => {
    Promise.all([
      api.get('/admin/assets'),
      api.get('/admin/currencies'),
    ]).then(([a, c]) => {
      const assetList = a.data.assets as Asset[]
      const currencyList = c.data.currencies as Currency[]
      setAssets(assetList)
      setCurrencies(currencyList)
      writeTTL(ASSETS_KEY, { assets: assetList, currencies: currencyList })
    }).catch(() => setError('Failed to load data'))
      .finally(() => setLoading(false))
  }, [])

  const filtered = assets.filter(a => {
    if (filter === 'active')   return a.is_active
    if (filter === 'inactive') return !a.is_active
    return true
  })

  function setField(k: string, v: string) {
    setForm(f => {
      const next = { ...f, [k]: v }
      if (k === 'unit_type' && v !== 'single') next.cost_basis_mode = 'fixed'
      if (k === 'data_type' && v === 'bank_balance') {
        next.unit_type = 'fractional'
        next.update_mode = 'manual'
        next.cost_basis_mode = 'fixed'
        next.symbol = ''
        next.locked_unit_cost = '1'
      }
      if (k === 'update_mode' && v === 'api') next.data_type = ''
      return next
    })
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    setSaving(true)
    try {
      const payload: Record<string, string> = {
        name: form.name, currency: form.currency,
        unit_type: form.unit_type, update_mode: form.update_mode,
        cost_basis_mode: form.cost_basis_mode,
      }
      if (form.data_type) payload.data_type = form.data_type
      if (form.update_mode === 'api') {
        payload.symbol = form.symbol
      }
      if (form.locked_unit_cost) payload.locked_unit_cost = form.locked_unit_cost
      const res = await api.post('/admin/assets', payload)
      setAssets(a => [res.data.asset, ...a])
      setForm({ ...BLANK_FORM })
      setShowForm(false)
    } catch (err: any) {
      setFormError(err?.response?.data?.error ?? 'Failed to create asset')
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(asset: Asset) {
    const route = asset.is_active ? `/admin/assets/${asset.id}/deactivate` : `/admin/assets/${asset.id}/activate`
    await api.patch(route)
    setAssets(a => a.map(x => x.id === asset.id ? { ...x, is_active: !x.is_active } : x))
  }

  async function handleDelete(id: string) {
    try {
      await api.delete(`/admin/assets/${id}`)
      setAssets(a => a.filter(x => x.id !== id))
    } catch (err: any) {
      alert(err?.response?.data?.error ?? 'Failed to delete asset')
    } finally {
      setDeletingId(null)
    }
  }

  if (loading) return <PageLoader />
  if (error)   return <div style={S.empty}>{error}</div>

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.heading}>Asset Catalog</h1>
          <p style={S.subheading}>All tradeable instruments and generic templates available to users.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button style={S.btnInfo} onClick={() => setShowInfo(s => !s)} title="Field reference">?</button>
          <button style={S.btnPrimary} onClick={() => { setShowForm(s => !s); setFormError(null) }}>
            {showForm ? 'Cancel' : '+ New Asset'}
          </button>
        </div>
      </div>

      {/* Info panel */}
      {showInfo && (
        <div style={S.infoOverlay} onClick={() => setShowInfo(false)}>
          <div style={S.infoPanel} onClick={e => e.stopPropagation()}>
            <div style={S.infoPanelHeader}>
              <span style={S.infoPanelTitle}>Field Reference</span>
              <button style={S.infoClose} onClick={() => setShowInfo(false)}>✕</button>
            </div>
            <div style={S.infoPanelBody}>

              <div style={S.infoSection}>
                <div style={S.infoSectionTitle}>Unit Type</div>
                <p style={S.infoIntro}>Defines what a single "unit" of this asset means, and whether fractional quantities are valid.</p>
                {[
                  { name: 'Whole', desc: 'Quantities must be whole integers. Used for listed equities, bonds, ETFs - anything traded in discrete share counts. You can hold 10 shares or 11 shares, never 10.5.' },
                  { name: 'Fractional', desc: 'Quantities can be decimals. Used for mutual funds (where allotment is in NAV units to 3-4 decimal places), crypto (0.00021 BTC), currency balances, or any instrument where partial ownership is possible.' },
                  { name: 'Single', desc: 'You always hold exactly one unit of this asset. The quantity field is hidden and fixed to 1. Used for things like a real estate property, a fixed deposit, or an insurance policy - something you either own in full or not at all. Cost basis is usually floating for these.' },
                ].map(item => (
                  <div key={item.name} style={S.infoEntry}>
                    <div style={S.infoEntryName}>{item.name}</div>
                    <div style={S.infoEntryDesc}>{item.desc}</div>
                  </div>
                ))}
              </div>

              <div style={S.infoSection}>
                <div style={S.infoSectionTitle}>Update Mode</div>
                <p style={S.infoIntro}>Controls how the current price of this asset is maintained.</p>
                {[
                  { name: 'Manual', desc: 'No automatic price feed. You update the value yourself by recording periodic snapshots (e.g. "as of today this holding is worth Rs 4,50,000"). Suitable for real estate, fixed deposits, unlisted instruments, or any asset without a live market price.' },
                  { name: 'API', desc: 'Price is fetched automatically from Twelve Data using the assigned symbol. A background job runs daily and queues a fetch for every active holding of this asset. Requires a valid symbol in the format expected by that data type (e.g. ICICIBANK:NSE for Indian equity, BTC/USD for crypto).' },
                ].map(item => (
                  <div key={item.name} style={S.infoEntry}>
                    <div style={S.infoEntryName}>{item.name}</div>
                    <div style={S.infoEntryDesc}>{item.desc}</div>
                  </div>
                ))}
              </div>

              <div style={S.infoSection}>
                <div style={S.infoSectionTitle}>Cost Basis Mode</div>
                <p style={S.infoIntro}>Determines how the invested cost is tracked relative to the current value.</p>
                {[
                  { name: 'Fixed', desc: 'Cost basis is locked in at the time of each purchase (buy lot). P&L = current value minus what you originally paid. This is the standard mode for all traded instruments - stocks, mutual funds, crypto. FIFO matching is used when lots are sold.' },
                  { name: 'Floating', desc: 'Cost basis always equals the current value, so P&L is always zero. This is correct for assets where gain/loss tracking is meaningless - for example a real estate property where you only care about the current worth, not the difference from some recorded purchase price. Only available for Single unit type assets.' },
                ].map(item => (
                  <div key={item.name} style={S.infoEntry}>
                    <div style={S.infoEntryName}>{item.name}</div>
                    <div style={S.infoEntryDesc}>{item.desc}</div>
                  </div>
                ))}
              </div>

              <div style={S.infoSection}>
                <div style={S.infoSectionTitle}>Locks</div>
                <p style={S.infoIntro}>Lock fields remove certain inputs from the transaction form and auto-fill them with a fixed value. This simplifies data entry when a field is always the same for a given asset.</p>
                {[
                  { name: 'Locked Unit Cost', desc: 'Hides the price-per-unit input in the add form and automatically fills it with this fixed value. The user only needs to enter the amount. The primary use case is a bank balance account: 1 unit = 1 rupee, so cost is locked to 1. Depositing Rs 10,000 means buying 10,000 units at Re 1 each. Withdrawing Rs 3,000 means selling 3,000 units. Balance = units remaining.' },
                ].map(item => (
                  <div key={item.name} style={S.infoEntry}>
                    <div style={S.infoEntryName}>{item.name}</div>
                    <div style={S.infoEntryDesc}>{item.desc}</div>
                  </div>
                ))}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Create form */}
      {showForm && (
        <div style={S.section}>
          <div style={S.sectionTitle}>New Asset</div>
          <form onSubmit={handleCreate} style={S.form}>
            <div style={S.formGrid}>
              <label style={S.label}>
                Name
                <input style={S.input} value={form.name} onChange={e => setField('name', e.target.value)} required placeholder="e.g. HDFC Bank" />
              </label>
              <label style={S.label}>
                Currency
                <SearchSelect
                  value={form.currency}
                  onChange={v => setField('currency', v)}
                  options={currencies.map(c => ({ value: c.code, label: `${c.code}: ${c.name}` }))}
                  placeholder="Select currency"
                  required
                />
              </label>
              <label style={S.label}>
                Unit Type
                <SearchSelect
                  value={form.unit_type}
                  onChange={v => setField('unit_type', v)}
                  options={UNIT_TYPES.map(t => ({ value: t, label: humanize(t) }))}
                />
              </label>
              <label style={S.label}>
                Update Mode
                <SearchSelect
                  value={form.update_mode}
                  onChange={v => setField('update_mode', v)}
                  options={UPDATE_MODES.map(m => ({ value: m, label: humanize(m) }))}
                />
              </label>
              <label style={S.label}>
                Cost Basis
                <SearchSelect
                  value={form.cost_basis_mode}
                  onChange={v => setField('cost_basis_mode', v)}
                  options={COST_MODES.filter(m => m === 'fixed' || form.unit_type === 'single').map(m => ({ value: m, label: humanize(m) }))}
                />
              </label>
              <label style={S.label}>
                Asset Type
                <SearchSelect
                  value={form.data_type}
                  onChange={v => setField('data_type', v)}
                  options={[
                    ...DATA_TYPES_MANUAL.map(t => ({ value: t, label: humanize(t) })),
                    ...DATA_TYPES_API.map(t => ({ value: t, label: humanize(t) })),
                  ]}
                  placeholder="Select type (optional)"
                />
              </label>
              {form.update_mode === 'api' && (
                <label style={S.label}>
                  Symbol
                  <input style={S.input} value={form.symbol} onChange={e => setField('symbol', e.target.value)} required
                    placeholder={
                      form.data_type === 'equity_india'      ? 'e.g. ICICIBANK:NSE' :
                      form.data_type === 'equity_us'         ? 'e.g. AAPL, MSFT' :
                      form.data_type === 'crypto'            ? 'e.g. BTC/USD' :
                      form.data_type === 'mutual_fund_india' ? 'e.g. 0P0000XV6E.BO' :
                      'Select data type first'
                    }
                  />
                </label>
              )}
              <label style={S.label}>
                Locked Unit Cost <span style={{ color: '#4A4F5E', fontWeight: 400 }}>(optional)</span>
                <input style={S.input} type="number" step="any" min="0"
                  value={form.locked_unit_cost}
                  onChange={e => setField('locked_unit_cost', e.target.value)}
                  placeholder="e.g. 1 (hides price field)" />
              </label>
            </div>
            {formError && <div style={S.formError}>{formError}</div>}
            <div style={{ marginTop: 16 }}>
              <button type="submit" style={S.btnPrimary} disabled={saving}>
                {saving ? 'Creating...' : 'Create Asset'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Filter tabs */}
      <div style={S.tabs}>
        {(['all', 'active', 'inactive'] as const).map(f => (
          <button key={f} style={{ ...S.tab, ...(filter === f ? S.tabActive : {}) }} onClick={() => setFilter(f)}>
            {humanize(f)}
          </button>
        ))}
        <span style={S.tabCount}>{filtered.length} assets</span>
      </div>

      {/* Assets table */}
      <div style={S.section}>
        {filtered.length === 0 ? (
          <div style={S.empty}>No assets found.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
          <table style={S.table}>
            <thead>
              <tr>
                {['Name', 'Currency', 'Unit', 'Mode', 'Data Type / Symbol', 'Cost Basis', 'Locked Cost', 'Holdings', 'Status', ''].map(h => (
                  <th key={h} style={S.th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => (
                <tr key={a.id} style={S.tr}>
                  <td style={{ ...S.td, fontWeight: 500, color: '#E8E8E8' }}>{a.name}</td>
                  <td style={S.td}>{a.currency}</td>
                  <td style={S.td}>{chip(humanize(a.unit_type), 'blue')}</td>
                  <td style={S.td}>{chip(humanize(a.update_mode), a.update_mode === 'api' ? 'gold' : 'gray')}</td>
                  <td style={S.td}>
                    {a.data_type
                      ? <span style={S.muted}>{humanize(a.data_type)} / <span style={{ fontFamily: 'monospace', color: '#E8E8E8' }}>{a.symbol}</span></span>
                      : <span style={S.muted}>-</span>}
                  </td>
                  <td style={S.td}>{chip(humanize(a.cost_basis_mode), a.cost_basis_mode === 'fixed' ? 'blue' : 'gray')}</td>
                  <td style={S.td}>
                    {a.locked_unit_cost != null
                      ? <span style={S.muted}>{a.locked_unit_cost}</span>
                      : <span style={S.muted}>-</span>}
                  </td>
                  <td style={{ ...S.td, color: a.holding_count > 0 ? '#E8E8E8' : '#4A4F5E' }}>{a.holding_count}</td>
                  <td style={S.td}>
                    {a.is_active
                      ? <span style={{ color: '#3CB371', fontSize: 12 }}>Active</span>
                      : <span style={{ color: '#4A4F5E', fontSize: 12 }}>Inactive</span>}
                  </td>
                  <td style={{ ...S.td, whiteSpace: 'nowrap' }}>
                    <button style={S.btnGhost} onClick={() => toggleActive(a)}>
                      {a.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      style={{ ...S.btnGhost, color: '#E05555', marginLeft: 6 }}
                      onClick={() => setDeletingId(a.id)}
                      disabled={a.holding_count > 0}
                      title={a.holding_count > 0 ? 'Cannot delete: has active holdings' : 'Delete'}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {deletingId && (
        <ConfirmDialog
          message="Delete this asset? This cannot be undone."
          confirmLabel="Delete"
          onConfirm={() => handleDelete(deletingId)}
          onCancel={() => setDeletingId(null)}
        />
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page:       { padding: '32px 40px', width: '100%', boxSizing: 'border-box' },
  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, gap: 16, flexWrap: 'wrap' },
  heading:    { fontSize: 22, fontWeight: 600, color: '#E8E8E8', margin: 0 },
  subheading: { fontSize: 13, color: '#4A4F5E', margin: '6px 0 0' },
  section:    { background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, padding: 24, marginBottom: 20 },
  sectionTitle: { fontSize: 12, fontWeight: 600, color: '#6B7A90', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 16 },
  tabs:       { display: 'flex', alignItems: 'center', gap: 4, marginBottom: 16 },
  tab:        { background: 'none', border: '1px solid #1E2733', borderRadius: 6, color: '#6B7A90', fontSize: 12, fontWeight: 500, padding: '5px 14px', cursor: 'pointer', fontFamily: 'inherit' },
  tabActive:  { background: '#1E2733', color: '#E8E8E8', borderColor: '#2A3444' },
  tabCount:   { marginLeft: 'auto', fontSize: 12, color: '#4A4F5E' },
  table:      { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 700 },
  th:         { textAlign: 'left', color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '6px 12px', borderBottom: '1px solid #1E2733' },
  tr:         { borderBottom: '1px solid #111820' },
  td:         { padding: '10px 12px', color: '#B0B8C8', verticalAlign: 'middle' },
  muted:      { color: '#4A4F5E', fontSize: 12 },
  chip:       { padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500 },
  empty:      { padding: 40, color: '#4A4F5E', fontSize: 13 },
  form:       { marginTop: 4 },
  formGrid:   { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16, alignItems: 'start' },
  label:      { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: '#6B7A90', fontWeight: 500 },
  input:      { background: '#0D1117', border: '1px solid #1E2733', borderRadius: 6, color: '#E8E8E8', fontSize: 13, padding: '8px 10px', fontFamily: 'inherit', outline: 'none' },
  fieldDesc:  { fontSize: 13, color: '#B0B8C8', fontWeight: 400, lineHeight: 1.5, background: '#1E2733', border: '1px solid #2A3444', borderRadius: 6, padding: '8px 12px', marginTop: 2 },
  formError:  { color: '#E05555', fontSize: 12, marginTop: 8 },
  btnPrimary: { background: '#C9973A', border: 'none', borderRadius: 6, color: '#0D1117', fontSize: 13, fontWeight: 600, padding: '8px 18px', cursor: 'pointer', fontFamily: 'inherit' },
  btnGhost:   { background: 'none', border: '1px solid #1E2733', borderRadius: 6, color: '#6B7A90', fontSize: 12, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit' },
  btnInfo:    { width: 32, height: 32, borderRadius: '50%', border: '1px solid #2A3444', background: '#1E2733', color: '#6B7A90', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  infoOverlay:      { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 200, display: 'flex', justifyContent: 'flex-end' },
  infoPanel:        { width: '100%', maxWidth: 480, background: '#161C26', borderLeft: '1px solid #1E2733', height: '100%', display: 'flex', flexDirection: 'column', overflowY: 'hidden' },
  infoPanelHeader:  { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '20px 24px', borderBottom: '1px solid #1E2733', flexShrink: 0 },
  infoPanelTitle:   { fontSize: 15, fontWeight: 600, color: '#E8E8E8' },
  infoClose:        { background: 'none', border: 'none', color: '#6B7A90', fontSize: 18, cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1, padding: 4 },
  infoPanelBody:    { overflowY: 'auto', padding: '24px', flex: 1, display: 'flex', flexDirection: 'column', gap: 32 },
  infoSection:      { display: 'flex', flexDirection: 'column', gap: 12 },
  infoSectionTitle: { fontSize: 11, fontWeight: 700, color: '#C9973A', textTransform: 'uppercase', letterSpacing: 0.8 },
  infoIntro:        { fontSize: 13, color: '#6B7A90', lineHeight: 1.6, margin: 0 },
  infoEntry:        { background: '#0D1117', border: '1px solid #1E2733', borderRadius: 8, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 6 },
  infoEntryName:    { fontSize: 13, fontWeight: 600, color: '#E8E8E8' },
  infoEntryDesc:    { fontSize: 13, color: '#B0B8C8', lineHeight: 1.65 },
}
