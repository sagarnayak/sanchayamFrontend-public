import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SanchayamLogo } from './SanchayamLogo'

interface NavBarProps {
  rightSlot?: React.ReactNode
}

export default function NavBar({ rightSlot }: NavBarProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <>
      <style>{css}</style>
      <nav className="navbar">
        <Link to="/" className="navbar-brand">
          <SanchayamLogo size={34} withBackground={true} />
          <span className="navbar-name">Sanchayam</span>
          <span className="navbar-sanskrit">सञ्चयम्</span>
        </Link>

        {rightSlot && (
          <>
            <button
              className="navbar-hamburger"
              onClick={() => setMenuOpen(o => !o)}
              aria-label="Menu"
            >
              <span /><span /><span />
            </button>
            <div className={`navbar-right ${menuOpen ? 'open' : ''}`}>
              {rightSlot}
            </div>
          </>
        )}
      </nav>
    </>
  )
}



const css = `
  .navbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 48px;
    height: 76px;
    border-bottom: 1px solid #1E2733;
    position: relative;
    box-sizing: border-box;
  }

  .navbar-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    text-decoration: none;
    color: #F4F4F0;
  }

  .navbar-name {
    font-size: 18px;
    font-weight: 500;
    letter-spacing: 0.3px;
  }

  .navbar-sanskrit {
    font-size: 14px;
    color: #C9973A;
    letter-spacing: 1px;
    margin-top: 1px;
  }

  .navbar-hamburger {
    display: none;
    flex-direction: column;
    gap: 5px;
    background: none;
    border: none;
    cursor: pointer;
    padding: 4px;
  }

  .navbar-hamburger span {
    display: block;
    width: 22px;
    height: 2px;
    background: #F4F4F0;
    border-radius: 2px;
  }

  .navbar-right {
    display: flex;
    align-items: center;
    gap: 24px;
  }

  @media (max-width: 768px) {
    .navbar {
      padding: 0 20px;
      height: 64px;
      flex-wrap: wrap;
      height: auto;
      padding-top: 16px;
      padding-bottom: 16px;
    }
    .navbar-sanskrit { display: none; }
    .navbar-hamburger { display: flex; }
    .navbar-right {
      display: none;
      width: 100%;
      padding: 12px 0 4px;
      border-top: 1px solid #1E2733;
      margin-top: 12px;
    }
    .navbar-right.open {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
    }
  }
`
