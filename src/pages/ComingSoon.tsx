interface Props { title: string }

export default function ComingSoon({ title }: Props) {
  return (
    <div style={{ padding: '40px 32px' }}>
      <h1 style={{ fontSize: '22px', fontWeight: 600, marginBottom: '8px' }}>{title}</h1>
      <p style={{ color: '#4A4F5E', fontSize: '14px' }}>Coming soon.</p>
    </div>
  )
}
