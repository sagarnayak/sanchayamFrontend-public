const ABBREVS = new Set(['FX', 'API', 'ID', 'URL', 'MF', 'USD', 'INR', 'NSE', 'BSE', 'SMTP'])

const LABELS: Record<string, string> = {
  mf_price:          'Mutual Fund Price',
  crypto_price:      'Crypto Price',
  fx_rate:           'FX Rate',
  equity_price:      'Equity Price',
  master_admin:      'Master Admin',
  specific_email:    'Email Address',
  specific_user:     'User',
  email:             'Email',
  webhook:           'Webhook',
  whole:             'Whole Units',
  fractional:        'Fractional Units',
  single:            'Single Value',
}

export const UNIT_TYPE_DESC: Record<string, string> = {
  whole:      'Buy and sell in whole numbers only. For shares, bonds, units where fractions are not allowed.',
  fractional: 'Decimal quantities allowed. For crypto, mutual funds, land, US equity.',
  single:     'No unit concept. The value you enter is the total current value. For bank balances and properties.',
}

export function humanize(str: string): string {
  if (LABELS[str]) return LABELS[str]
  return str
    .split(/[-_\s]+/)
    .map(word => {
      const up = word.toUpperCase()
      if (ABBREVS.has(up)) return up
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    })
    .join(' ')
}

export const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

// Indian number system formatter for the integer part of a number.
// Only formats the integer portion; callers append decimals separately.
export function enIN(n: number): string {
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(Math.floor(n)).toString()
  if (abs.length <= 3) return sign + abs
  const last3 = abs.slice(-3)
  const rest = abs.slice(0, -3)
  const parts: string[] = []
  let i = rest.length
  while (i > 0) { parts.unshift(rest.slice(Math.max(0, i - 2), i)); i -= 2 }
  return sign + parts.join(',') + ',' + last3
}

export function fmtMajor(val: number, dec: number): string {
  const d = Math.max(dec, 2)
  const sign = val < 0 ? '-' : ''
  const rounded = Math.round(Math.abs(val) * 10 ** d)
  const divisor = 10 ** d
  return sign + enIN(Math.floor(rounded / divisor)) + '.' + (rounded % divisor).toString().padStart(d, '0')
}

export function fmtQty(n: number | null): string {
  if (n === null || isNaN(n as number)) return '-'
  if ((n as number) % 1 === 0) return enIN(n as number)
  const abs = Math.abs(n as number)
  const fixed = abs.toFixed(8).replace(/\.?0+$/, '')
  const [intStr, fracStr = ''] = fixed.split('.')
  return ((n as number) < 0 ? '-' : '') + enIN(parseInt(intStr || '0', 10)) + (fracStr ? '.' + fracStr : '')
}

export function fmtDisplayDate(iso: string): string {
  const m = parseInt(iso.slice(5, 7), 10) - 1
  const d = parseInt(iso.slice(8, 10), 10)
  return `${d} ${MONTHS_SHORT[m]} ${iso.slice(0, 4)}`
}

export function fmtMoney(minor: string, dec: number): string {
  const n = Math.round(parseFloat(minor))
  if (!isFinite(n)) return '-'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (dec === 0) return sign + enIN(abs)
  const divisor = 10 ** dec
  return sign + enIN(Math.floor(abs / divisor)) + '.' + (abs % divisor).toString().padStart(dec, '0')
}
