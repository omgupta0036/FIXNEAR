import { Outlet } from 'react-router-dom';
import Navbar from '../components/Navbar';

export default function PublicLayout({ onToggleTheme, theme, showNavbar = true, children }) {
  return <div className="min-h-screen flex flex-col fn-bg fn-text">
    {showNavbar && <Navbar onToggleTheme={onToggleTheme} theme={theme}/>}
    <main className="flex-1">{children || <Outlet/>}</main>
  </div>;
}
