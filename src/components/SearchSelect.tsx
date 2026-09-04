import { useState, useRef, useEffect } from 'react'

export interface SelectOption { value: string; label: string }

interface Props {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  required?: boolean
  disabled?: boolean
  allowFreeInput?: boolean
}

export default function SearchSelect({ value, onChange, options, placeholder = 'Select...', required, disabled, allowFreeInput }: Props) {
  const [open, setOpen]             = useState(false)
  const [search, setSearch]         = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const searchRef    = useRef<HTMLInputElement>(null)

  const selected = options.find(o => o.value === value)
  const filtered = options.filter(o => o.label.toLowerCase().includes(search.toLowerCase()))
  const showFreeOption = allowFreeInput && search.trim() && !filtered.some(o => o.label.toLowerCase() === search.toLowerCase())

  useEffect(() => {
    if (open) {
      setSearch('')
      setHighlighted(0)
      setTimeout(() => searchRef.current?.focus(), 10)
    }
  }, [open])

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [])

  const allOptions = showFreeOption
    ? [{ value: search.trim(), label: `Use: "${search.trim()}"` }, ...filtered]
    : filtered

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlighted(h => Math.min(h + 1, allOptions.length - 1)) }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setHighlighted(h => Math.max(h - 1, 0)) }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (allOptions[highlighted]) {
        onChange(allOptions[highlighted].value)
        setOpen(false)
      } else if (allowFreeInput && search.trim()) {
        onChange(search.trim())
        setOpen(false)
      }
    }
    if (e.key === 'Escape') setOpen(false)
  }

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <button
        type="button"
        disabled={disabled}
        style={{ ...S.trigger, color: selected ? '#E8E8E8' : '#4A4F5E', opacity: disabled ? 0.5 : 1 }}
        onClick={() => !disabled && setOpen(o => !o)}
      >
        <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected?.label ?? (value || placeholder)}
        </span>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </button>

      {open && (
        <div style={S.dropdown}>
          <div style={S.searchWrap}>
            <input
              ref={searchRef}
              value={search}
              onChange={e => {
                setSearch(e.target.value)
                setHighlighted(0)
                if (allowFreeInput) onChange(e.target.value)
              }}
              onKeyDown={onKeyDown}
              placeholder="Type to search..."
              style={S.searchInput}
            />
          </div>
          <div style={S.list}>
            {allOptions.length === 0 ? (
              <div style={S.empty}>{allowFreeInput ? 'Type to add' : 'No options'}</div>
            ) : allOptions.map((opt, i) => (
              <div
                key={opt.value}
                style={{
                  ...S.option,
                  background: i === highlighted ? '#1E2733' : opt.value === value ? 'rgba(201,151,58,0.08)' : 'transparent',
                  color: i === 0 && showFreeOption ? '#6B7A90' : opt.value === value ? '#C9973A' : '#E8E8E8',
                  fontStyle: i === 0 && showFreeOption ? 'italic' : 'normal',
                }}
                onMouseEnter={() => setHighlighted(i)}
                onMouseDown={() => { onChange(opt.value); setOpen(false) }}
              >
                {opt.label}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* hidden input to participate in form required validation */}
      {required && (
        <input
          type="text" required value={value} readOnly tabIndex={-1}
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
  dropdown: {
    position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 200,
    background: '#161C26', border: '1px solid #2A3444', borderRadius: 8,
    boxShadow: '0 8px 24px rgba(0,0,0,0.5)', overflow: 'hidden',
  },
  searchWrap: { padding: '8px 8px 6px', borderBottom: '1px solid #1E2733' },
  searchInput: {
    width: '100%', background: '#0D1117', border: '1px solid #1E2733', borderRadius: 5,
    color: '#E8E8E8', fontSize: 12, padding: '6px 8px', fontFamily: 'inherit',
    outline: 'none', boxSizing: 'border-box',
  },
  list:   { maxHeight: 220, overflowY: 'auto' },
  option: { padding: '9px 12px', fontSize: 13, cursor: 'pointer' },
  empty:  { padding: '10px 12px', color: '#4A4F5E', fontSize: 12 },
}
