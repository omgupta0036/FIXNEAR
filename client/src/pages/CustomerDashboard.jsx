import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, MapPin, RefreshCw, Search, WalletCards, Bell, Compass } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import CategoryGrid, { SERVICE_CATEGORIES } from '../components/CategoryGrid';
import ProviderCard from '../components/ProviderCard';
import BookingModal from '../components/BookingModal';
import CustomerProfile from '../components/CustomerProfile';
import CustomerBookingCard from '../components/CustomerBookingCard';
import BookingCollection from '../components/BookingCollection';
import NotificationBell from '../components/NotificationBell';
import { customerDashboardSectionFromSearch } from '../utils/authRouting';
import InvoiceSection from '../components/InvoiceSection';
import NotificationList from '../components/NotificationList';
import SupportCenter from '../components/SupportCenter';
import SavedProfessionalsPage from '../components/SavedProfessionalsPage';
import MessagesCenter from '../components/MessagesCenter';

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' }, { value: 'accepted', label: 'Accepted' },
  { value: 'provider_on_the_way', label: 'Provider on the way' }, { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'rejected', label: 'Rejected' }
];

const CustomerDashboard = () => {
  const navigate = useNavigate();
  const { user, updateUser } = useAuth();
  const { socket } = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();
  const focusBookingId = searchParams.get('booking') || '';
  const focusedBookingRef = useRef(null);
  const section = customerDashboardSectionFromSearch(searchParams);
  const [bookings, setBookings] = useState([]);
  const [providers, setProviders] = useState([]);
  const [category, setCategory] = useState('');
  const [showProviderSearch, setShowProviderSearch] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [error, setError] = useState('');
  const coordinates = user?.location?.coordinates;

  const loadBookings = useCallback(async () => {
    setBookingsLoading(true);
    try {
      const { data } = await api.get('/bookings/my-bookings?limit=100');
      setBookings(Array.isArray(data?.bookings) ? data.bookings : []);
      setError('');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not load your bookings.'); }
    finally { setBookingsLoading(false); }
  }, []);

  const searchProviders = useCallback(async (selected = category, searchCoords = coordinates) => {
    if (!Array.isArray(searchCoords) || searchCoords.length !== 2) {
      setError('Save a service location in My Profile or allow current location to find nearby providers.');
      return;
    }
    setProvidersLoading(true); setError('');
    try {
      const { data } = await api.get('/providers/nearby', { params: { lng: searchCoords[0], lat: searchCoords[1], category: selected || 'all', page: 1, limit: 20 } });
      setProviders(data?.providers || []);
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not search providers.'); }
    finally { setProvidersLoading(false); }
  }, [category, coordinates]);

  const locateAndSearch = (selected = category) => {
    if (!navigator.geolocation) { setError('This browser does not support location search.'); return; }
    setProvidersLoading(true); setError('');
    navigator.geolocation.getCurrentPosition(({ coords: position }) => {
      void searchProviders(selected, [position.longitude, position.latitude]);
    }, () => { setProvidersLoading(false); setError('Location permission was not granted. Allow it in browser settings and try again.'); }, { timeout: 10000, maximumAge: 60000 });
  };

  useEffect(() => { void loadBookings(); }, [loadBookings]);
  useEffect(() => {
    if (!focusBookingId || bookingsLoading) return;
    const timer = window.setTimeout(() => focusedBookingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    return () => window.clearTimeout(timer);
  }, [focusBookingId, bookingsLoading]);
  useEffect(() => {
    if (!socket?.on) return undefined;
    const refresh = () => { void loadBookings(); };
    socket.on('booking_status_updated', refresh);
    socket.on('tracking_status_updated', refresh);
    socket.on('connect', refresh);
    return () => {
      socket.off('booking_status_updated', refresh);
      socket.off('tracking_status_updated', refresh);
      socket.off('connect', refresh);
    };
  }, [socket, loadBookings]);

  const selectSection = (nextSection) => {
    setSearchParams({ section: nextSection });
    setError('');
  };
  const createBookingSucceeded = () => { setSelectedProvider(null); selectSection('bookings'); void loadBookings(); };
  const cancelBooking = async (bookingId, cancellationReason) => {
    await api.patch(`/bookings/${bookingId}/cancel`, { cancellationReason });
    await loadBookings();
  };
  const renderBookingCollection = (items, emptyTitle, emptyMessage) => bookingsLoading && items.length === 0
    ? <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">Loading your bookings…</div>
    : <BookingCollection bookings={items} focusBookingId={focusBookingId} statusOptions={STATUS_OPTIONS} emptyTitle={emptyTitle} emptyMessage={emptyMessage}>{(pageBookings) => <div className="grid min-w-0 gap-4 grid-cols-1 lg:grid-cols-[repeat(2,minmax(0,1fr))]">{pageBookings.map((booking) => <CustomerBookingCard ref={String(booking._id) === focusBookingId ? focusedBookingRef : undefined} key={booking._id} booking={booking} focused={String(booking._id) === focusBookingId} onRefresh={loadBookings} onCancel={cancelBooking}/>)}</div>}</BookingCollection>;

  return <div className="fn-page-shell min-h-full px-4 py-6 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-7xl">
      <header className="fn-surface mb-5 flex flex-col justify-between gap-4 rounded-3xl p-5 shadow-sm sm:flex-row sm:items-center sm:p-7">
        <div><p className="text-xs font-bold uppercase tracking-[.18em] text-brand-green-dark">FixNear · Customer</p><h1 className="mt-1 text-2xl font-bold sm:text-3xl">Hello, {user?.name?.split(' ')[0] || 'there'}</h1><p className="mt-2 flex items-start gap-1.5 text-sm text-slate-500"><MapPin size={15} className="mt-0.5 shrink-0"/>{user?.location?.address || 'Add a saved service address in My Profile'}</p></div>
        <div className="flex items-center gap-2 self-start sm:self-auto"><NotificationBell/><button type="button" onClick={() => { if (section === 'bookings') void loadBookings(); else api.get('/auth/me').then(({ data }) => { const fresh = data?.data?.user || data?.user; if (fresh) updateUser(fresh); }).catch((requestError) => setError(requestError.response?.data?.message || 'Could not refresh your profile.')); }} className="fn-secondary-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><RefreshCw size={15}/>Refresh</button></div>
      </header>

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      {section === 'overview' && <section aria-labelledby="customer-overview-title" className="space-y-5">
        <div><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Your FixNear account</p><h2 id="customer-overview-title" className="mt-1 text-2xl font-bold">Overview</h2><p className="mt-1 text-sm text-slate-500">Quick access to your service requests and account.</p></div>
        <div className="grid gap-4 sm:grid-cols-3"><OverviewCard icon={<CalendarDays size={19}/>} label="All bookings" value={bookings.length}/><OverviewCard icon={<WalletCards size={19}/>} label="Completed jobs" value={bookings.filter((booking) => booking.status === 'completed').length}/><OverviewCard icon={<Bell size={19}/>} label="Account" value="Ready"/></div>
        <div className="flex flex-wrap gap-3"><button type="button" onClick={() => selectSection('bookings')} className="fn-primary-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"><CalendarDays size={16}/>View my bookings</button><button type="button" onClick={() => navigate('/customer?section=services')} className="fn-secondary-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"><Compass size={16}/>Explore services</button></div>
      </section>}

      {section === 'bookings' && <main>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Your service requests</p><h2 className="mt-1 text-2xl font-bold">My Bookings</h2><p className="mt-1 text-sm text-slate-500">Booking details, provider updates and service location in one place.</p></div><button type="button" onClick={() => { setShowProviderSearch((show) => !show); setError(''); }} className="fn-primary-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"><Search size={16}/>{showProviderSearch ? 'Close service search' : 'Find a service'}</button></div>
        {showProviderSearch && <section className="mb-6 rounded-2xl border border-[#E6E8EC] bg-white p-4 sm:p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">Find a local professional</h3><p className="text-xs text-slate-500">Search uses a location you choose or have saved in your profile.</p></div><button type="button" onClick={() => locateAndSearch()} className="fn-secondary-button rounded-xl px-3 py-2 text-xs font-bold">Use current location</button></div><CategoryGrid categories={SERVICE_CATEGORIES} selectedCategory={category || 'all'} onSelectCategory={(value) => { setCategory(value); void searchProviders(value); }}/>{providersLoading ? <p className="mt-4 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">Searching nearby…</p> : providers.length ? <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{providers.map((provider) => <ProviderCard key={provider._id} provider={provider} onBook={setSelectedProvider} showSave/>)}</div> : <div className="mt-4 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">Choose a category to search nearby providers.</div>}</section>}

        {renderBookingCollection(bookings, bookings.length ? 'No matching bookings' : 'No bookings yet', bookings.length ? 'Change your search or filters to see other bookings.' : 'When you book a service, its provider and updates will appear here.')}
      </main>}

      {section === 'profile' && <CustomerProfile/>}
      {section === 'saved' && <SavedProfessionalsPage/>}
      {section === 'messages' && <MessagesCenter role="customer"/>}
      {section === 'invoices' && <InvoiceSection/>}
      {section === 'payments' && <section><div className="mb-4"><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Completed bookings</p><h2 className="mt-1 text-2xl font-bold">Payments</h2><p className="mt-1 text-sm text-slate-500">Payment details and available actions are shown with each completed booking.</p></div>{renderBookingCollection(bookings.filter((booking) => booking.status === 'completed'), 'No completed bookings yet', 'Payment details will appear here when you have completed bookings.')}</section>}
      {section === 'notifications' && <section><div className="mb-4"><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Updates for you</p><h2 className="mt-1 text-2xl font-bold">Notifications</h2></div><NotificationList/></section>}
      {section === 'support' && <SupportCenter role="customer"/>}
    </div>
    <BookingModal isOpen={Boolean(selectedProvider)} provider={selectedProvider} onClose={() => setSelectedProvider(null)} onBookingSuccess={createBookingSucceeded}/>
  </div>;
};

function OverviewCard({ icon, label, value }) {
  return <article className="rounded-2xl border border-[#E6E8EC] bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-2"><p className="text-sm text-slate-500">{label}</p><span className="rounded-xl bg-brand-blue-soft p-2 text-brand-blue">{icon}</span></div><p className="mt-3 text-2xl font-bold">{value}</p></article>;
}

export default CustomerDashboard;
