import NavBar from '../components/NavBar'
import { Link } from 'react-router-dom'
import { SanchayamLogo } from '../components/SanchayamLogo'

export default function LandingPage() {
  return (
    <div className="landing">
      <style>{css}</style>

      <NavBar rightSlot={
        <Link to="/login" className="btn-outline">Sign in</Link>
      } />

      {/* Hero */}
      <section className="hero">
        <div className="hero-badge">PRIVATE PORTFOLIO TRACKER</div>
        <h1 className="hero-title">
          Every asset you own,{' '}
          <span className="gold">one clear picture</span>
        </h1>
        <p className="hero-sub">
          Equity, mutual funds, real estate, crypto, and bank balances unified under one portfolio. Track cost basis, P&L, and net worth across currencies.
        </p>
        <div className="hero-actions">
          <a href="mailto:hi@sanchayam.com" className="btn-primary">Request access</a>
          <a href="#how-it-works" className="hero-link">See how it works</a>
        </div>
      </section>

      {/* Stats strip */}
      <div className="stats-strip">
        {stats.map(s => (
          <div key={s.label} className="stat">
            <div className="stat-value">{s.value}</div>
            <div className="stat-label">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Features */}
      <section id="how-it-works" className="features">
        <div className="section-header">
          <h2>Built for the serious investor</h2>
          <p className="section-sub">Not a spreadsheet. Not a bank app. Something in between.</p>
        </div>
        <div className="features-grid">
          {features.map(f => (
            <div key={f.title} className="feature-card">
              <div className="feature-tag">{f.tag}</div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Asset classes */}
      <section className="assets-section">
        <h2>Every asset class, one model</h2>
        <div className="assets-grid">
          {assetClasses.map(a => (
            <div key={a.name} className="asset-card">
              <div className="asset-icon">{a.icon}</div>
              <div className="asset-name">{a.name}</div>
              <div className="asset-sub">{a.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <SanchayamLogo size={48} withBackground={true} />
        <h2>Know your real net worth</h2>
        <p>Invite-only. Private by design. Your data stays yours.</p>
        <a href="mailto:hi@sanchayam.com" className="btn-primary">Request an invite</a>
      </section>

      {/* Footer */}
      <footer className="footer">
        <div className="footer-brand">
          <SanchayamLogo size={22} withBackground={true} />
          <span>Sanchayam · सञ्चयम्</span>
        </div>
        <span className="footer-note">Private. Invite-only.</span>
      </footer>
    </div>
  )
}


const stats = [
  { value: 'NSE · BSE', label: 'Indian equity' },
  { value: 'FIFO', label: 'Cost basis method' },
  { value: 'Multi-currency', label: 'FX conversion built-in' },
  { value: 'Family view', label: 'Shared portfolio access' },
]

const features = [
  {
    tag: 'PORTFOLIO',
    title: 'Unified across asset classes',
    desc: 'Equity, MF, real estate, crypto, and bank balances tracked in one place. No separate apps, no manual reconciliation.',
  },
  {
    tag: 'P&L',
    title: 'Accurate cost basis and gains',
    desc: 'FIFO lot tracking for every buy and sell. See realized and unrealized gains per holding, not just portfolio totals.',
  },
  {
    tag: 'FX',
    title: 'Multi-currency by default',
    desc: 'Hold US stocks in USD, Indian equity in INR, and crypto in BTC. Everything is converted to your base currency at current rates.',
  },
  {
    tag: 'FAMILY',
    title: 'Shared family view',
    desc: 'Connect with family members and get a consolidated view of combined holdings with configurable view or edit access.',
  },
  {
    tag: 'PRICING',
    title: 'Live market data',
    desc: 'Real-time prices for NSE, BSE, NASDAQ, NYSE, mutual fund NAVs, and crypto. All from a single source.',
  },
  {
    tag: 'PRIVACY',
    title: 'Invite-only access',
    desc: 'No public signup. No ads. No selling of data. Access is by invite only and your portfolio stays private.',
  },
]

const assetClasses = [
  { icon: '📈', name: 'Equity', sub: 'NSE · BSE · NASDAQ · NYSE' },
  { icon: '🏦', name: 'Mutual Funds', sub: 'NAV-based, daily pricing' },
  { icon: '🏠', name: 'Real Estate', sub: 'Property and land' },
  { icon: '₿', name: 'Crypto', sub: 'BTC · ETH · USDT and more' },
  { icon: '💰', name: 'Bank Balance', sub: 'Savings and deposits' },
]

const css = `
  .landing {
    background: #0D1117;
    color: #F4F4F0;
    font-family: 'Inter', 'Helvetica Neue', Arial, sans-serif;
    min-height: 100vh;
  }

  /* Buttons */
  .btn-outline {
    padding: 10px 22px;
    border: 1px solid #C9973A;
    border-radius: 8px;
    color: #C9973A;
    text-decoration: none;
    font-size: 14px;
    font-weight: 500;
    transition: background 0.2s, color 0.2s;
    min-height: 44px;
    display: flex;
    align-items: center;
  }
  .btn-outline:hover {
    background: #C9973A;
    color: #0D1117;
  }
  .btn-primary {
    padding: 14px 32px;
    background: #C9973A;
    color: #0D1117;
    border: none;
    border-radius: 8px;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    min-height: 44px;
    transition: background 0.2s;
  }
  .btn-primary:hover {
    background: #E8B84B;
  }

  /* Hero */
  .hero {
    text-align: center;
    padding: 96px 24px 72px;
    max-width: 860px;
    margin: 0 auto;
  }
  .hero-badge {
    display: inline-block;
    padding: 6px 16px;
    border: 1px solid #1E2733;
    border-radius: 100px;
    font-size: 11px;
    color: #8A8F9E;
    letter-spacing: 1.5px;
    margin-bottom: 36px;
  }
  .hero-title {
    font-size: clamp(36px, 6vw, 64px);
    font-weight: 600;
    line-height: 1.1;
    letter-spacing: -1.5px;
    margin: 0 auto 24px;
  }
  .gold { color: #C9973A; }
  .hero-sub {
    font-size: clamp(15px, 2vw, 18px);
    color: #8A8F9E;
    max-width: 520px;
    margin: 0 auto 40px;
    line-height: 1.7;
  }
  .hero-actions {
    display: flex;
    gap: 20px;
    justify-content: center;
    align-items: center;
    flex-wrap: wrap;
  }
  .hero-link {
    color: #8A8F9E;
    font-size: 14px;
    text-decoration: none;
    min-height: 44px;
    display: flex;
    align-items: center;
  }

  /* Stats */
  .stats-strip {
    border-top: 1px solid #1E2733;
    border-bottom: 1px solid #1E2733;
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0;
    padding: 0;
  }
  .stat {
    text-align: center;
    padding: 28px 40px;
    border-right: 1px solid #1E2733;
  }
  .stat:last-child { border-right: none; }
  .stat-value {
    font-size: 16px;
    font-weight: 600;
    color: #C9973A;
    margin-bottom: 4px;
  }
  .stat-label {
    font-size: 11px;
    color: #8A8F9E;
    letter-spacing: 0.5px;
  }

  /* Features */
  .features {
    padding: 88px 48px;
    max-width: 1100px;
    margin: 0 auto;
  }
  .section-header {
    text-align: center;
    margin-bottom: 56px;
  }
  .section-header h2 {
    font-size: clamp(24px, 4vw, 36px);
    font-weight: 600;
    letter-spacing: -0.5px;
    margin-bottom: 10px;
  }
  .section-sub {
    color: #8A8F9E;
    font-size: 15px;
  }
  .features-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
  }
  .feature-card {
    background: #161C26;
    border: 1px solid #1E2733;
    border-radius: 16px;
    padding: 28px 24px;
  }
  .feature-tag {
    display: inline-block;
    padding: 4px 10px;
    background: #0D1117;
    border: 1px solid #1E2733;
    border-radius: 6px;
    font-size: 10px;
    color: #C9973A;
    letter-spacing: 1px;
    margin-bottom: 16px;
  }
  .feature-card h3 {
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 10px;
    letter-spacing: -0.1px;
  }
  .feature-card p {
    font-size: 13px;
    color: #8A8F9E;
    line-height: 1.7;
  }

  /* Assets */
  .assets-section {
    padding: 72px 48px;
    background: #0A0D12;
    border-top: 1px solid #1E2733;
    border-bottom: 1px solid #1E2733;
    text-align: center;
  }
  .assets-section h2 {
    font-size: clamp(22px, 3vw, 28px);
    font-weight: 600;
    margin-bottom: 36px;
  }
  .assets-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 16px;
    max-width: 900px;
    margin: 0 auto;
  }
  .asset-card {
    background: #161C26;
    border: 1px solid #1E2733;
    border-radius: 12px;
    padding: 24px 12px;
  }
  .asset-icon { font-size: 26px; margin-bottom: 10px; }
  .asset-name { font-size: 13px; font-weight: 500; margin-bottom: 4px; }
  .asset-sub { font-size: 10px; color: #8A8F9E; line-height: 1.5; }

  /* CTA */
  .cta {
    text-align: center;
    padding: 96px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 20px;
  }
  .cta h2 {
    font-size: clamp(24px, 4vw, 36px);
    font-weight: 600;
    letter-spacing: -0.5px;
  }
  .cta p {
    color: #8A8F9E;
    font-size: 15px;
    line-height: 1.7;
  }

  /* Footer */
  .footer {
    border-top: 1px solid #1E2733;
    padding: 28px 48px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }
  .footer-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: #8A8F9E;
  }
  .footer-note {
    font-size: 12px;
    color: #4A4F5E;
  }

  /* Mobile */
  @media (max-width: 768px) {
    .hero { padding: 64px 20px 56px; }

    .stats-strip { flex-direction: column; }
    .stat { border-right: none; border-bottom: 1px solid #1E2733; padding: 20px 24px; }
    .stat:last-child { border-bottom: none; }

    .features { padding: 64px 20px; }
    .features-grid { grid-template-columns: 1fr; }

    .assets-section { padding: 56px 20px; }
    .assets-grid { grid-template-columns: repeat(2, 1fr); }
    .assets-grid .asset-card:last-child { grid-column: 1 / -1; }

    .cta { padding: 72px 20px; }

    .footer { padding: 24px 20px; }
  }

  @media (min-width: 769px) and (max-width: 1024px) {
    .features { padding: 72px 32px; }
    .features-grid { grid-template-columns: repeat(2, 1fr); }
    .assets-grid { grid-template-columns: repeat(3, 1fr); }
    .assets-grid .asset-card:nth-child(4) { grid-column: 1; }
    .assets-grid .asset-card:nth-child(5) { grid-column: 2; }
    .footer { padding: 28px 32px; }
  }
`
