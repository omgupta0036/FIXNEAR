import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  MapPin,
  Search,
  Sun,
  Moon,
  Menu,
  X,
  User,
  LogOut,
  LayoutDashboard,
  ChevronDown
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { customerDashboardPathForSection, dashboardPathForRole } from '../utils/authRouting';

const Navbar = ({
  searchQuery = '',
  onSearchChange,
  locationLabel = 'Detect location',
  onDetectLocation,
  onToggleTheme,
  theme
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [localIsDark, setLocalIsDark] = useState(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('fixnear-theme');
    if (saved) return saved === 'dark';
    return document.documentElement.classList.contains('dark');
  });
  const isDark = typeof theme === 'string' ? theme === 'dark' : localIsDark;

  const accountMenuRef = useRef(null);

  // Sync theme state with <html> class and localStorage
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('fixnear-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('fixnear-theme', 'light');
    }
  }, [isDark]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target)
      ) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
  }, [location.pathname, location.search]);

  const dashboardPath = dashboardPathForRole(user?.role);
  const profilePath = customerDashboardPathForSection('profile');
  const customerSection = new URLSearchParams(location.search).get('section') || 'bookings';
  const servicesPath = user?.role === 'provider' ? '/provider?tab=services' : customerDashboardPathForSection('services');

  const handleLogout = async () => {
    try {
      if (logout) {
        await logout();
      }
      navigate('/login');
    } catch {
      navigate('/login');
    }
  };

  const handleSearchInput = (e) => {
    if (onSearchChange) {
      onSearchChange(e.target.value);
    }
  };

  const isLandingPage = location.pathname === '/';

  return (
    <header className="sticky top-0 z-40 w-full bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="h-16 flex items-center justify-between gap-3 sm:gap-4">
          {/* Left: Brand Logo + Compact Location Pill */}
          <div className="flex items-center gap-3 sm:gap-5 min-w-0">
            <Link
              to="/"
              aria-label="FixNear home"
              className="flex items-center shrink-0 group focus:outline-none"
            >
              <img src="/fixnear-logo.svg" alt="FixNEAR — The Right Help. Right Nearby. Right Now." className="hidden h-11 w-auto max-w-[230px] transition-transform group-hover:scale-[1.02] sm:block" />
              <img src="/fixnear-icon.svg" alt="FixNear" className="h-9 w-9 transition-transform group-hover:scale-105 sm:hidden" />
            </Link>

            {/* Compact Location Selector (when handler provided or on landing) */}
            {onDetectLocation && (
              <button
                type="button"
                onClick={onDetectLocation}
              className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100/80 dark:bg-slate-900 hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 text-left max-w-[190px] transition-colors"
                title="Update current location"
              >
                <MapPin className="w-3.5 h-3.5 text-[#0754A5] dark:text-blue-400 shrink-0" />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                  {locationLabel}
                </span>
              </button>
            )}
          </div>

          {/* Center: Compact Search Bar (shown on desktop when onSearchChange is wired) */}
          {!isLandingPage && onSearchChange && (
            <div className="hidden lg:flex items-center flex-1 max-w-md mx-2">
              <div className="relative w-full flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={handleSearchInput}
                  placeholder="Search services or professionals..."
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-brand-green transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Right: Nav Links, Theme Toggle & User Account */}
          <div className="flex items-center gap-2 sm:gap-3">
            <nav className="hidden xl:flex items-center gap-0.5">
              {isLandingPage ? <>
                <Link to="/" aria-current="page" className="rounded-lg px-2.5 py-2 text-xs font-semibold text-brand-blue bg-brand-blue-soft">Home</Link>
                <Link to={servicesPath} className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-blue">Services</Link>
                <a href="#popular-services" className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-blue">Projects</a>
                <Link to="/register?role=provider" className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-blue">Become a Partner</Link>
                <a href="#more" className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-blue">More</a>
              </> : <Link to={servicesPath} className="px-3 py-2 rounded-xl text-xs font-medium text-slate-600 transition-colors hover:text-brand-blue">Explore Services</Link>}

              {user?.role === 'provider' && (
                <Link to={dashboardPath} aria-current={location.pathname === dashboardPath ? 'page' : undefined} className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors ${location.pathname === dashboardPath ? 'text-slate-900 dark:text-white bg-slate-100/80 dark:bg-slate-800/80' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>
                  Partner Console
                </Link>
              )}
              {user?.role === 'customer' && <>
                <Link to={customerDashboardPathForSection('bookings')} aria-current={location.pathname === '/customer' && customerSection === 'bookings' ? 'page' : undefined} className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors ${location.pathname === '/customer' && customerSection === 'bookings' ? 'text-brand-blue bg-brand-blue-soft dark:text-blue-300 dark:bg-slate-800/80' : 'text-slate-600 dark:text-slate-400 hover:text-brand-blue dark:hover:text-white'}`}>My Bookings</Link>
                <Link to={profilePath} aria-current={location.pathname === '/customer' && customerSection === 'profile' ? 'page' : undefined} className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors ${location.pathname === '/customer' && customerSection === 'profile' ? 'text-brand-blue bg-brand-blue-soft dark:text-blue-300 dark:bg-slate-800/80' : 'text-slate-600 dark:text-slate-400 hover:text-brand-blue dark:hover:text-white'}`}>My Profile</Link>
              </>}
            </nav>

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={() => onToggleTheme ? onToggleTheme() : setLocalIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 transition-colors"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            {/* Desktop Auth / Profile Controls */}
            {!user ? (
              <div className="hidden sm:flex items-center gap-2">
                <Link
                  to="/login"
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="fn-primary-button px-4 py-2 rounded-xl text-xs font-semibold shadow-sm"
                >
                  Sign up
                </Link>
              </div>
            ) : (
              <div className="relative hidden sm:block" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <img src="/fixnear-icon.svg" alt="" className="h-7 w-7" />
                  <div className="text-left max-w-[110px]">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate leading-tight">
                      {user.name || 'Account'}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 capitalize leading-tight">
                      {user.role || 'Customer'}
                    </p>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg py-1.5 z-50">
                    <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {user.name || 'Signed in user'}
                      </p>
                      {user.email && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {user.email}
                        </p>
                      )}
                    </div>

                    {user.role === 'customer' && <Link to={customerDashboardPathForSection('overview')} className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"><LayoutDashboard className="w-4 h-4 text-slate-400"/><span>Customer Overview</span></Link>}
                    <Link
                      to={dashboardPath}
                      aria-current={user.role === 'provider' && location.pathname === dashboardPath || user.role === 'customer' && location.pathname === '/customer' && customerSection === 'bookings' ? 'page' : undefined}
                      className={`flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${user.role === 'customer' && location.pathname === '/customer' && customerSection === 'bookings' ? 'bg-brand-blue-soft text-brand-blue dark:bg-slate-800 dark:text-blue-300' : ''}`}
                    >
                      <LayoutDashboard className="w-4 h-4 text-slate-400" />
                      <span>
                        {user.role === 'provider'
                          ? 'Provider Dashboard'
                          : 'My Bookings'}
                      </span>
                    </Link>

                    {user.role === 'customer' && <Link to={profilePath} aria-current={location.pathname === '/customer' && customerSection === 'profile' ? 'page' : undefined} className={`flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${location.pathname === '/customer' && customerSection === 'profile' ? 'bg-brand-blue-soft text-brand-blue dark:bg-slate-800 dark:text-blue-300' : ''}`}><User className="w-4 h-4 text-slate-400"/><span>My Profile</span></Link>}

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/30 transition-colors"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              className="xl:hidden w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200"
            >
              {mobileMenuOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <Menu className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="xl:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 pt-3 pb-5 space-y-3">
          {onDetectLocation && (
            <button
              type="button"
              onClick={onDetectLocation}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-left text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <MapPin className="w-4 h-4 text-[#0754A5] dark:text-blue-400 shrink-0" />
              <span className="truncate">{locationLabel}</span>
            </button>
          )}

          <div className="flex flex-col space-y-1">
            {isLandingPage ? <>
              <Link to="/" className="px-3 py-2.5 rounded-xl text-sm font-semibold text-brand-blue bg-brand-blue-soft">Home</Link>
              <Link to={servicesPath} onClick={() => setMobileMenuOpen(false)} className="px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 hover:bg-slate-100">Services</Link>
              <a href="#popular-services" onClick={() => setMobileMenuOpen(false)} className="px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 hover:bg-slate-100">Projects</a>
              <Link to="/register?role=provider" className="px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 hover:bg-slate-100">Become a Partner</Link>
              <a href="#more" onClick={() => setMobileMenuOpen(false)} className="px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 hover:bg-slate-100">More</a>
            </> : <Link to="/" className="px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900">Explore Services</Link>}

            {user && (
              <>
                <Link to={dashboardPath} aria-current={user.role === 'provider' && location.pathname === dashboardPath || user.role === 'customer' && location.pathname === '/customer' && customerSection === 'bookings' ? 'page' : undefined} className={`px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center gap-2 ${user.role === 'provider' && location.pathname === dashboardPath || user.role === 'customer' && location.pathname === '/customer' && customerSection === 'bookings' ? 'bg-brand-blue-soft text-brand-blue dark:bg-slate-800 dark:text-blue-300' : ''}`}><LayoutDashboard className="w-4 h-4 text-slate-400"/><span>{user.role === 'provider' ? 'Provider Dashboard' : 'My Bookings'}</span></Link>
                {user.role === 'customer' && <Link to={profilePath} aria-current={location.pathname === '/customer' && customerSection === 'profile' ? 'page' : undefined} className={`px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center gap-2 ${location.pathname === '/customer' && customerSection === 'profile' ? 'bg-brand-blue-soft text-brand-blue dark:bg-slate-800 dark:text-blue-300' : ''}`}><User className="w-4 h-4 text-slate-400"/><span>My Profile</span></Link>}
              </>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            {!user ? (
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  to="/login"
                  className="py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-center text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="fn-primary-button py-2.5 rounded-xl text-center text-xs font-semibold"
                >
                  Sign up
                </Link>
              </div>
            ) : (
              <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img src="/fixnear-icon.svg" alt="" className="h-8 w-8 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {user.name || 'Account'}
                    </p>
                    <p className="text-[11px] text-slate-500 capitalize">
                      {user.role || 'Customer'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

export default Navbar;
