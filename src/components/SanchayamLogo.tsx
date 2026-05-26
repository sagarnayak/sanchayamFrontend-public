interface Props {
  size?: number
  withBackground?: boolean
}

// Canonical mark: 4 rising bars + curve connecting their tops.
// Bar positions: x=12,30,48,66, heights: 20,36,52,70, tops at y=70,54,38,20
// Curve: M19,70 Q37,54 55,38 T73,20

export function SanchayamLogo({ size = 40, withBackground = true }: Props) {
  const id = `sl-${size}-${withBackground ? 'bg' : 'plain'}`

  if (withBackground) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E8B84B" />
            <stop offset="100%" stopColor="#B8832A" />
          </linearGradient>
        </defs>
        <rect width="100" height="100" rx="20" fill="#161C26" />
        <rect x="12" y="70" width="14" height="20" rx="3" fill={`url(#${id})`} opacity="0.45" />
        <rect x="30" y="54" width="14" height="36" rx="3" fill={`url(#${id})`} opacity="0.62" />
        <rect x="48" y="38" width="14" height="52" rx="3" fill={`url(#${id})`} opacity="0.80" />
        <rect x="66" y="20" width="14" height="70" rx="3" fill={`url(#${id})`} />
        <path d="M19,70 Q37,54 55,38 T73,20" stroke="#E8B84B" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </svg>
    )
  }

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ flexShrink: 0 }}>
      <rect x="12" y="70" width="14" height="20" rx="3" fill="#C9973A" opacity="0.5" />
      <rect x="30" y="54" width="14" height="36" rx="3" fill="#C9973A" opacity="0.65" />
      <rect x="48" y="38" width="14" height="52" rx="3" fill="#C9973A" opacity="0.82" />
      <rect x="66" y="20" width="14" height="70" rx="3" fill="#C9973A" />
      <path d="M19,70 Q37,54 55,38 T73,20" stroke="#E8B84B" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  )
}
