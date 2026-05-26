export default function PageLoader() {
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      height: '60vh',
      gap: 16,
    }}>
      <div style={{ position: 'relative', width: 48, height: 48 }}>
        <style>{`
          @keyframes sanchayam-spin {
            to { transform: rotate(360deg); }
          }
        `}</style>
        <div style={{
          position: 'absolute',
          inset: 0,
          borderRadius: '50%',
          border: '3px solid #1E2733',
        }} />
        <div style={{
          position: 'absolute',
          inset: 0,
          borderRadius: '50%',
          border: '3px solid transparent',
          borderTopColor: '#C9973A',
          animation: 'sanchayam-spin 0.75s linear infinite',
        }} />
      </div>
      <span style={{ color: '#4A4F5E', fontSize: 13 }}>Loading...</span>
    </div>
  )
}
