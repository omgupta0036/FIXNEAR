import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, BriefcaseBusiness, CalendarDays, ChevronDown, Bot, CreditCard,
  FileText, LayoutDashboard, LogOut, Menu, MessageCircle, Settings, ShieldCheck,
  UserRound, WalletCards, X, Wrench, Bookmark
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import NotificationBell from '../components/NotificationBell';
import ServiceSearchAutocomplete from '../components/ServiceSearchAutocomplete';
import DashboardToastViewport from '../components/DashboardToastViewport';
import api from '../services/api';

const customerItems = [
  { label: 'Overview', to: '/customer?section=overview', icon: LayoutDashboard, section: 'overview' },
  { label: 'Explore Services', to: '/customer?section=services', icon: Wrench, section: 'services' },
  { label: 'My Bookings', to: '/customer?section=bookings', icon: CalendarDays, section: 'bookings' },
  { label: 'Saved Professionals', to: '/customer?section=saved', icon: Bookmark, section: 'saved' },
  { label: 'Messages', to: '/customer?section=messages', icon: MessageCircle, section: 'messages' },
  { label: 'Payments', to: '/customer?section=payments', icon: CreditCard, section: 'payments' },
  { label: 'Notifications', to: '/customer?section=notifications', icon: Bell, section: 'notifications' },
  { label: 'My Profile', to: '/customer?section=profile', icon: UserRound, section: 'profile' },
  { label: 'Invoices', to: '/customer?section=invoices', icon: FileText, section: 'invoices' },
  { label: 'Settings', to: '/customer?section=profile', icon: Settings, section: 'profile' },
  { label: 'Help & AI Support', to: '/customer?section=support', icon: Bot, section: 'support' }
];

const providerItems = [
  { label: 'Overview', tab: 'overview', icon: LayoutDashboard },
  { label: 'Jobs', tab: 'jobs', icon: BriefcaseBusiness },
  { label: 'Messages', tab: 'messages', icon: MessageCircle },
  { label: 'Services & Rates', tab: 'services', icon: Wrench },
  { label: 'Payments & Earnings', tab: 'earnings', icon: WalletCards },
  { label: 'Invoices', tab: 'invoices', icon: FileText },
  { label: 'Notifications', tab: 'notifications', icon: Bell },
  { label: 'Help & AI Support', tab: 'support', icon: Bot },
  { label: 'Reviews', tab: 'reviews', icon: ShieldCheck },
  { label: 'My Profile', tab: 'profile', icon: UserRound }
];

const pageTitles = {
  overview: 'Overview', bookings: 'My Bookings', profile: 'My Profile', invoices: 'Invoices',
  payments: 'Payments', notifications: 'Notifications', services: 'Explore Services', saved: 'Saved Professionals', messages: 'Messages', support: 'Help & AI Support'
};

function DashboardLayout({ role }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const isProvider = role === 'provider';
  const currentTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const currentSection = new URLSearchParams(location.search).get('section') || 'bookings';
  const title = isProvider
    ? (providerItems.find((item) => item.tab === currentTab)?.label || 'Overview')
    : location.pathname.endsWith('/services') ? pageTitles.services : (pageTitles[currentSection] || 'Overview');

  useEffect(() => { setMobileOpen(false); setProfileOpen(false); }, [location.pathname, location.search]);

  const signOut = async () => {
    if (isProvider) {
      try { await api.post('/bookings/tracking/stop-all'); } catch { /* Local geolocation watchers still stop as the dashboard unmounts. */ }
    }
    await logout();
    navigate('/login', { replace: true });
  };
  const openServiceCategory = (categoryId) => {
    if (isProvider) return;
    setSearchQuery('');
    navigate(`/customer?section=services&category=${encodeURIComponent(categoryId)}`);
  };

  const items = isProvider ? providerItems.map((item) => ({
    ...item,
    to: `/provider${item.tab === 'overview' ? '' : `?tab=${item.tab}`}`,
    active: currentTab === item.tab
  })) : customerItems.map((item) => ({
    ...item,
    active: item.section === currentSection && !location.pathname.endsWith('/services')
  }));

  const sidebar = <aside className={`fixed inset-y-0 left-0 z-50 flex w-[min(82vw,272px)] flex-col border-r border-[#E6E8EC] bg-white shadow-xl transition-transform duration-200 lg:translate-x-0 lg:shadow-none ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
    <div className="flex h-[76px] items-center justify-between border-b border-[#E6E8EC] px-5">
      <Link to="/" aria-label="FixNear home"><img src="/fixnear-logo-horizontal.svg" alt="FixNear" className="h-10 w-auto max-w-[190px]"/></Link>
      <button type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"><X size={18}/></button>
    </div>
    <div className="px-5 py-4"><p className="text-[10px] font-bold uppercase tracking-[.17em] text-brand-blue">{isProvider ? 'Provider workspace' : 'Customer workspace'}</p><p className="mt-1 truncate text-sm font-semibold text-[#252B33]">{user?.name || 'FixNear account'}</p></div>
    <nav aria-label={isProvider ? 'Provider dashboard' : 'Customer dashboard'} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-4">
      {items.map(({ label, to, icon: Icon, active, disabled }) => disabled
        ? <div key={label} aria-disabled="true" title="This section is not available yet" className="flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400"><Icon size={17}/><span className="flex-1">{label}</span><span className="text-[9px] font-semibold uppercase tracking-wide">Soon</span></div>
        : <Link key={label} to={to} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? 'bg-brand-green-soft text-brand-green-dark' : 'text-slate-600 hover:bg-slate-50 hover:text-brand-blue'}`}><Icon size={17}/><span>{label}</span></Link>)}
    </nav>
    <div className="border-t border-[#E6E8EC] p-3"><button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700"><LogOut size={17}/>Logout</button></div>
  </aside>;

  return <div className="min-h-screen bg-[#F5F7F5] text-[#252B33]">
    {sidebar}
    {mobileOpen && <button type="button" aria-label="Close navigation overlay" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-40 bg-slate-950/35 lg:hidden"/>}
    <div className="min-h-screen lg:pl-[272px]">
      <header className="sticky top-0 z-30 border-b border-[#E6E8EC] bg-white/95 backdrop-blur">
        <div className="flex min-h-[76px] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <button type="button" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)} className="rounded-xl border border-[#E6E8EC] p-2.5 text-slate-600 lg:hidden"><Menu size={19}/></button>
          <div className="min-w-[120px] flex-1"><p className="text-[10px] font-semibold text-slate-400">Dashboard <span className="px-1">/</span> {title}</p><h1 className="truncate text-lg font-bold sm:text-xl">{title}</h1></div>
          <div className="hidden max-w-md flex-1 md:block">{isProvider ? <input aria-label="Search provider dashboard" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search dashboard…" className="w-full rounded-xl border border-[#E6E8EC] bg-[#F5F7F5] px-4 py-2.5 text-sm outline-none transition focus:border-brand-green focus:bg-white"/> : <ServiceSearchAutocomplete value={searchQuery} onChange={setSearchQuery} onSelect={openServiceCategory} ariaLabel="Search home services" placeholder="Search services…" inputClassName="w-full rounded-xl border border-[#E6E8EC] bg-[#F5F7F5] py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-brand-green focus:bg-white"/>}</div>
          <NotificationBell/>
          <div className="relative">
            <button type="button" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen} className="flex max-w-[190px] items-center gap-2 rounded-xl border border-[#E6E8EC] bg-white p-1.5 pr-2.5 hover:bg-slate-50"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-blue-soft text-sm font-bold text-brand-blue">{user?.name?.charAt(0)?.toUpperCase() || 'F'}</span><span className="hidden min-w-0 text-left sm:block"><span className="block truncate text-xs font-semibold">{user?.name || 'Account'}</span><span className="block text-[10px] capitalize text-slate-500">{role}</span></span><ChevronDown size={14} className="hidden text-slate-400 sm:block"/></button>
            {profileOpen && <div className="absolute right-0 top-full z-40 mt-2 w-52 rounded-2xl border border-[#E6E8EC] bg-white p-2 shadow-lg"><div className="border-b border-slate-100 px-3 py-2"><p className="truncate text-xs font-semibold">{user?.name}</p><p className="truncate text-[11px] text-slate-500">{user?.email}</p></div>{!isProvider && <Link to="/customer?section=overview" className="block rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50">Overview</Link>}<Link to={isProvider ? '/provider?tab=profile' : '/customer?section=profile'} className="block rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50">My Profile</Link><button type="button" onClick={signOut} className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-rose-700 hover:bg-rose-50">Logout</button></div>}
          </div>
        </div>
        <div className="px-4 pb-3 md:hidden">{isProvider ? <input aria-label="Search provider dashboard" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search dashboard…" className="w-full rounded-xl border border-[#E6E8EC] bg-[#F5F7F5] px-4 py-2.5 text-sm outline-none focus:border-brand-green"/> : <ServiceSearchAutocomplete value={searchQuery} onChange={setSearchQuery} onSelect={openServiceCategory} ariaLabel="Search home services" placeholder="Search services…" inputClassName="w-full rounded-xl border border-[#E6E8EC] bg-[#F5F7F5] py-2.5 pl-10 pr-4 text-sm outline-none focus:border-brand-green"/>}</div>
      </header>
      <main className="min-w-0 px-4 py-5 sm:px-6 sm:py-7 lg:px-8"><Outlet context={{ searchQuery, setSearchQuery }}/></main>
    </div>
    <DashboardToastViewport/>
  </div>;
}

export function CustomerDashboardLayout() { return <DashboardLayout role="customer"/>; }
export function ProviderDashboardLayout() { return <DashboardLayout role="provider"/>; }
