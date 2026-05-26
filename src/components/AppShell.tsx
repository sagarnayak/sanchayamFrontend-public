import { useState } from 'react'
import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom'
import ConfirmDialog from './ConfirmDialog'
import { useAuth } from '../context/AuthContext'
import { SanchayamLogo } from './SanchayamLogo'

const IconDashboard = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
    <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
  </svg>
)

const IconProfile = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
  </svg>
)

const IconConnections = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/>
    <path d="M2 20c0-3 2.7-5 6-5"/><path d="M16 15c3.3 0 6 2 6 5"/>
    <path d="M9 15h6"/>
  </svg>
)

const IconAdmin = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z"/>
  </svg>
)

const IconCollectors = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
  </svg>
)

const IconFx = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
  </svg>
)

const IconPortfolio = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
  </svg>
)

const IconHoldings = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
  </svg>
)

const IconAssets = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>
    <line x1="12" y1="12" x2="12" y2="16"/><line x1="10" y1="14" x2="14" y2="14"/>
  </svg>
)

const IconPrices = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>
  </svg>
)

const IconNotifications = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
  </svg>
)

const IconLogout = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
  </svg>
)


interface NavItem {
  to: string
  label: string
  icon: React.ReactNode
  end?: boolean
}

function NavLinkItem({ to, label, icon, end, mobile }: NavItem & { mobile?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const isActive = end
    ? location.pathname === to
    : location.pathname === to || location.pathname.startsWith(to + '/')

  return (
    <a
      href={to}
      className={`shell-nav-item${isActive ? ' shell-nav-item--active' : ''}`}
      onClick={e => {
        e.preventDefault()
        if (!isActive) navigate(to)
      }}
    >
      {icon}
      {mobile ? <span className="shell-bottom-label">{label}</span> : <span>{label}</span>}
    </a>
  )
}

export default function AppShell() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [confirmingLogout, setConfirmingLogout] = useState(false)

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const navItems: NavItem[] = [
    { to: '/dashboard',   label: 'Dashboard',   icon: <IconDashboard /> },
    { to: '/portfolio',   label: 'Portfolio',   icon: <IconPortfolio />,  end: true },
    { to: '/holdings',    label: 'Holdings',    icon: <IconHoldings />,   end: true },
    { to: '/connections', label: 'Connections',  icon: <IconConnections /> },
    ...(user?.is_master_admin ? [
      { to: '/admin',            label: 'Admin',      icon: <IconAdmin />,     end: true },
      { to: '/admin/collectors',     label: 'Collectors',     icon: <IconCollectors />,     end: true },
      { to: '/admin/fx',             label: 'FX Rates',       icon: <IconFx />,             end: true },
      { to: '/admin/notifications',  label: 'Notifications',  icon: <IconNotifications />,  end: true },
      { to: '/admin/assets',         label: 'Assets',         icon: <IconAssets />,          end: true },
      { to: '/admin/prices',         label: 'Prices',         icon: <IconPrices />,          end: true },
    ] : []),
    { to: '/profile',     label: 'Profile',      icon: <IconProfile /> },
  ]

  return (
    <div className="shell-root">
      <style>{css}</style>

      {/* sidebar - desktop */}
      <aside className="shell-sidebar">
        <Link to="/dashboard" className="shell-brand">
          <SanchayamLogo size={28} withBackground={false} />
          <div>
            <div className="shell-brand-name">Sanchayam</div>
            <div className="shell-brand-sanskrit">सञ्चयम्</div>
          </div>
        </Link>

        <nav className="shell-nav">
          {navItems.map(item => (
            <NavLinkItem key={item.to} {...item} />
          ))}
        </nav>

        <div className="shell-user">
          <div className="shell-user-info">
            <div className="shell-user-name">{user?.name}</div>
            <div className="shell-user-code">{user?.profile_code}</div>
          </div>
          <button className="shell-logout" onClick={() => setConfirmingLogout(true)} title="Sign out">
            <IconLogout />
          </button>
        </div>
      </aside>

      {/* main content */}
      <main className="shell-main">
        <Outlet />
      </main>

      {/* bottom nav - mobile */}
      <nav className="shell-bottom-nav">
        {navItems.map(item => (
          <NavLinkItem key={item.to} {...item} mobile />
        ))}
        <button className="shell-nav-item shell-bottom-logout" onClick={() => setConfirmingLogout(true)}>
          <IconLogout />
          <span className="shell-bottom-label">Sign out</span>
        </button>
      </nav>
      {confirmingLogout && (
        <ConfirmDialog
          message="Are you sure you want to sign out?"
          confirmLabel="Sign out"
          onConfirm={handleLogout}
          onCancel={() => setConfirmingLogout(false)}
        />
      )}
    </div>
  )
}

const css = `
  .shell-root {
    display: flex;
    min-height: 100vh;
    background: #0D1117;
    color: #F4F4F0;
    font-family: 'Inter', 'Helvetica Neue', Arial, sans-serif;
  }

  /* ---- sidebar ---- */
  .shell-sidebar {
    width: 220px;
    min-height: 100vh;
    background: #0D1117;
    border-right: 1px solid #1E2733;
    display: flex;
    flex-direction: column;
    position: fixed;
    top: 0;
    left: 0;
    bottom: 0;
    z-index: 10;
  }

  .shell-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 24px 20px 20px;
    border-bottom: 1px solid #1E2733;
    text-decoration: none;
  }

  .shell-brand-name {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.2px;
    color: #F4F4F0;
  }

  .shell-brand-sanskrit {
    font-size: 11px;
    color: #C9973A;
    margin-top: 1px;
  }

  .shell-nav {
    flex: 1;
    padding: 16px 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .shell-nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 8px;
    color: #8A8F9E;
    text-decoration: none;
    font-size: 14px;
    font-weight: 500;
    transition: background 0.15s, color 0.15s;
    border: none;
    background: none;
    cursor: pointer;
    width: 100%;
    font-family: inherit;
  }

  .shell-nav-item:hover {
    background: #161C26;
    color: #F4F4F0;
  }

  .shell-nav-item--active {
    color: #C9973A;
    background: rgba(201, 151, 58, 0.08);
  }

  .shell-nav-item--active:hover {
    background: rgba(201, 151, 58, 0.12);
    color: #C9973A;
  }

  .shell-user {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 16px 20px;
    border-top: 1px solid #1E2733;
  }

  .shell-user-info {
    flex: 1;
    min-width: 0;
  }

  .shell-user-name {
    font-size: 13px;
    font-weight: 500;
    color: #F4F4F0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .shell-user-code {
    font-size: 11px;
    color: #4A4F5E;
    margin-top: 2px;
  }

  .shell-logout {
    background: none;
    border: none;
    color: #4A4F5E;
    cursor: pointer;
    padding: 6px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    transition: color 0.15s, background 0.15s;
    flex-shrink: 0;
  }

  .shell-logout:hover {
    color: #E05555;
    background: rgba(224, 85, 85, 0.08);
  }


  /* ---- main content ---- */
  .shell-main {
    flex: 1;
    margin-left: 220px;
    min-height: 100vh;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .shell-main::-webkit-scrollbar {
    display: none;
  }

  /* ---- bottom nav (mobile only) ---- */
  .shell-bottom-nav {
    display: none;
  }

  @media (max-width: 768px) {
    .shell-sidebar {
      display: none;
    }

    .shell-main {
      margin-left: 0;
      padding-bottom: 64px;
    }

    .shell-bottom-nav {
      display: flex;
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: #0D1117;
      border-top: 1px solid #1E2733;
      z-index: 10;
      height: 60px;
    }

    .shell-bottom-nav .shell-nav-item {
      flex: 1;
      flex-direction: column;
      justify-content: center;
      gap: 3px;
      padding: 6px 4px;
      border-radius: 0;
    }

    .shell-bottom-label {
      font-size: 10px;
    }

    .shell-bottom-logout {
      flex: 1;
      flex-direction: column;
      justify-content: center;
      gap: 3px;
      padding: 6px 4px;
      border-radius: 0;
    }
  }
`
