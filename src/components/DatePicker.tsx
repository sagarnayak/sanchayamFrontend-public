import { useState, useRef, useEffect } from 'react'

interface Props {
  value: string     // YYYY-MM-DD or ''
  onChange: (v: string) => void
  required?: boolean
  placeholder?: string
}

type View = 'day' | 'month' | 'year'

const MONTHS_LONG  = ['January','February','March','April','May','June','July','August','September','October','November','December']
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const WEEK         = ['Su','Mo','Tu','We','Th','Fr','Sa']

function toISO(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`
}

function display(iso: string) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

function todayISO() {
  const t = new Date()
  return toISO(t.getFullYear(), t.getMonth() + 1, t.getDate())
}

// decade start: floor to nearest 12
function decadeStart(y: number) { return Math.floor(y / 12) * 12 }

export default function DatePicker({ value, onChange, required, placeholder = 'Select date' }: Props) {
  const today = todayISO()
  const now   = new Date()

  const initY = value ? +value.slice(0,4) : now.getFullYear()
  const initM = value ? +value.slice(5,7) : now.getMonth() + 1

  const [open,  setOpen]  = useState(false)
  const [view,  setView]  = useState<View>('day')
  const [viewY, setViewY] = useState(initY)
  const [viewM, setViewM] = useState(initM)
  const ref = useRef<HTMLDivElement>(null)

  // when opening, sync view to selected value
  useEffect(() => {
    if (open) {
      setView('day')
      if (value) { setViewY(+value.slice(0,4)); setViewM(+value.slice(5,7)) }
    }
  }, [open])

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  // ---------- day view ----------
  const totalDays = new Date(viewY, viewM, 0).getDate()
  const startDay  = new Date(viewY, viewM - 1, 1).getDay()

  function prevDay() {
    if (viewM === 1) { setViewY(y => y - 1); setViewM(12) } else setViewM(m => m - 1)
  }
  function nextDay() {
    if (viewM === 12) { setViewY(y => y + 1); setViewM(1) } else setViewM(m => m + 1)
  }

  // ---------- year view ----------
  const yStart = decadeStart(viewY)

  function prevYears() { setViewY(y => y - 12) }
  function nextYears() { setViewY(y => y + 12) }

  // ---------- render ----------
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {/* trigger */}
      <button
        type="button"
        style={{ ...S.trigger, color: value ? '#E8E8E8' : '#4A4F5E' }}
        onClick={() => setOpen(o => !o)}
      >
        <span style={{ flex: 1, textAlign: 'left' }}>{display(value) || placeholder}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0 }}>
          <rect x="3" y="4" width="18" height="18" rx="2"/>
          <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
          <line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
      </button>

      {open && (
        <div style={S.calendar}>

          {/* ===== DAY VIEW ===== */}
          {view === 'day' && (
            <>
              <div style={S.header}>
                <button type="button" style={S.nav} onClick={prevDay}>‹</button>
                <button
                  type="button" style={S.headerLabel}
                  onClick={() => setView('month')}
                  title="Pick month / year"
                >
                  {MONTHS_LONG[viewM-1]} {viewY}
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginLeft: 4 }}>
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                <button type="button" style={S.nav} onClick={nextDay}>›</button>
              </div>

              <div style={S.grid}>
                {WEEK.map(d => <div key={d} style={S.weekLabel}>{d}</div>)}
                {Array(startDay).fill(null).map((_, i) => <div key={`p${i}`} />)}
                {Array(totalDays).fill(null).map((_, i) => {
                  const day = i + 1
                  const iso = toISO(viewY, viewM, day)
                  const sel = iso === value
                  const tod = iso === today
                  return (
                    <button key={day} type="button"
                      style={{ ...S.day,
                        background: sel ? '#C9973A' : tod ? 'rgba(201,151,58,0.15)' : 'transparent',
                        color:      sel ? '#0D1117'  : tod ? '#C9973A'              : '#E8E8E8',
                        fontWeight: sel || tod ? 600 : 400,
                        border:     tod && !sel ? '1px solid rgba(201,151,58,0.4)' : '1px solid transparent',
                      }}
                      onClick={() => { onChange(iso); setOpen(false) }}
                    >{day}</button>
                  )
                })}
              </div>

              <div style={S.footer}>
                <button type="button" style={S.todayBtn}
                  onClick={() => { onChange(today); setOpen(false) }}
                >Today</button>
              </div>
            </>
          )}

          {/* ===== MONTH VIEW ===== */}
          {view === 'month' && (
            <>
              <div style={S.header}>
                <button type="button" style={S.nav} onClick={() => setViewY(y => y - 1)}>‹</button>
                <button
                  type="button" style={S.headerLabel}
                  onClick={() => setView('year')}
                  title="Pick year"
                >
                  {viewY}
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginLeft: 4 }}>
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                <button type="button" style={S.nav} onClick={() => setViewY(y => y + 1)}>›</button>
              </div>

              <div style={S.monthGrid}>
                {MONTHS_SHORT.map((name, i) => {
                  const m    = i + 1
                  const sel  = m === viewM && viewY === (value ? +value.slice(0,4) : -1)
                  const curr = m === (now.getMonth()+1) && viewY === now.getFullYear()
                  return (
                    <button key={name} type="button"
                      style={{ ...S.monthBtn,
                        background: sel  ? '#C9973A'              : curr ? 'rgba(201,151,58,0.15)' : 'transparent',
                        color:      sel  ? '#0D1117'              : curr ? '#C9973A'              : '#E8E8E8',
                        fontWeight: sel || curr ? 600 : 400,
                        border:     curr && !sel ? '1px solid rgba(201,151,58,0.4)' : '1px solid transparent',
                      }}
                      onClick={() => { setViewM(m); setView('day') }}
                    >{name}</button>
                  )
                })}
              </div>
            </>
          )}

          {/* ===== YEAR VIEW ===== */}
          {view === 'year' && (
            <>
              <div style={S.header}>
                <button type="button" style={S.nav} onClick={prevYears}>‹</button>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#E8E8E8' }}>
                  {yStart} – {yStart + 11}
                </span>
                <button type="button" style={S.nav} onClick={nextYears}>›</button>
              </div>

              <div style={S.monthGrid}>
                {Array(12).fill(null).map((_, i) => {
                  const y   = yStart + i
                  const sel = y === (value ? +value.slice(0,4) : -1)
                  const cur = y === now.getFullYear()
                  return (
                    <button key={y} type="button"
                      style={{ ...S.monthBtn,
                        background: sel ? '#C9973A'              : cur ? 'rgba(201,151,58,0.15)' : 'transparent',
                        color:      sel ? '#0D1117'              : cur ? '#C9973A'              : '#E8E8E8',
                        fontWeight: sel || cur ? 600 : 400,
                        border:     cur && !sel ? '1px solid rgba(201,151,58,0.4)' : '1px solid transparent',
                      }}
                      onClick={() => { setViewY(y); setView('month') }}
                    >{y}</button>
                  )
                })}
              </div>
            </>
          )}

        </div>
      )}

      {required && (
        <input type="text" required value={value} readOnly tabIndex={-1}
          style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: 0, height: 0, bottom: 0, left: 0 }}
        />
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  trigger: {
    width: '100%', background: '#0D1117', border: '1px solid #1E2733', borderRadius: 6,
    fontSize: 13, padding: '8px 10px', fontFamily: 'inherit', cursor: 'pointer',
    display: 'flex', alignItems: 'center', gap: 8, outline: 'none',
  },
  calendar: {
    position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 200,
    background: '#161C26', border: '1px solid #2A3444', borderRadius: 10,
    boxShadow: '0 8px 24px rgba(0,0,0,0.5)', width: 252, overflow: 'hidden',
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '10px 8px 8px', borderBottom: '1px solid #1E2733',
  },
  headerLabel: {
    background: 'none', border: 'none', color: '#E8E8E8', fontSize: 13, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center',
    padding: '4px 8px', borderRadius: 4, gap: 0,
  },
  nav: {
    background: 'none', border: 'none', color: '#6B7A90', cursor: 'pointer',
    padding: '2px 8px', fontSize: 20, lineHeight: 1, borderRadius: 4, fontFamily: 'inherit',
  },
  grid: {
    display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, padding: '8px 8px 6px',
  },
  monthGrid: {
    display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, padding: '12px 8px',
  },
  weekLabel: { textAlign: 'center', fontSize: 10, color: '#4A4F5E', padding: '2px 0 4px', fontWeight: 600 },
  day: {
    width: '100%', aspectRatio: '1', border: 'none', borderRadius: 4,
    fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1,
  },
  monthBtn: {
    padding: '10px 4px', border: 'none', borderRadius: 6, fontSize: 12,
    cursor: 'pointer', fontFamily: 'inherit', textAlign: 'center',
  },
  footer: { padding: '6px 8px 8px', borderTop: '1px solid #1E2733', textAlign: 'center' },
  todayBtn: {
    background: 'none', border: 'none', color: '#C9973A', fontSize: 12,
    cursor: 'pointer', fontFamily: 'inherit',
  },
}
