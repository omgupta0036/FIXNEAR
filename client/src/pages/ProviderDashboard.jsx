import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, Check, MessageCircle, Phone, Plus, Power, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { formatINR, formatIndianDate, formatIndianPhone } from '../utils/formatters';
import { SERVICE_CATEGORIES } from '../components/CategoryGrid';
import NotificationBell from '../components/NotificationBell';
import NotificationList from '../components/NotificationList';
import ProviderLocationSharing from '../components/ProviderLocationSharing';
import BookingCollection from '../components/BookingCollection';
import BookingDetails from '../components/BookingDetails';
import BookingCancelControl from '../components/BookingCancelControl';
import RescheduleControls from '../components/RescheduleControls';
import BookingPaymentPanel from '../components/BookingPaymentPanel';
import BookingPricePanel from '../components/BookingPricePanel';
import InvoiceSection from '../components/InvoiceSection';
import ProviderEarnings from '../components/ProviderEarnings';
import SupportCenter from '../components/SupportCenter';
import MessagesCenter from '../components/MessagesCenter';
import { canProviderTransition, getProviderStatusActions } from '../utils/bookingActions';
import { filterProviderJobs, getProviderJobCounts, JOB_FILTERS } from '../utils/providerJobs';

const initialService = { name: '', category: 'plumber', description: '', startingPrice: '', serviceArea: '' };
const ProviderDashboard = () => {
  const { user, updateUser } = useAuth();
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') || 'overview';
  const allowedTabs = ['overview', 'requests', 'jobs', 'completed', 'cancelled', 'rejected', 'invoices', 'notifications', 'messages', 'services', 'earnings', 'reviews', 'profile', 'support'];
  const tab = allowedTabs.includes(requestedTab) ? requestedTab : 'overview';
  const focusBookingId = searchParams.get('booking') || '';
  const [bookings, setBookings] = useState([]);
  const [jobFilter, setJobFilter] = useState('all');
  const [services, setServices] = useState([]);
  const [draft, setDraft] = useState(initialService);
  const [profileDraft, setProfileDraft] = useState({ name: user?.name || '', phone: user?.phone || '', bio: user?.bio || '', hourlyRate: user?.hourlyRate || '', serviceCategory: user?.serviceCategory || 'other', experienceYears: user?.experienceYears ?? 0, address: user?.location?.address || '' });
  const [profileCoords, setProfileCoords] = useState(null);
  const [error, setError] = useState('');
  const [trackingNotice, setTrackingNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState(null);
  const [available, setAvailable] = useState(user?.isAvailable === true);
  const [autoLocationSharingConsent, setAutoLocationSharingConsent] = useState(user?.autoLocationSharingConsent === true);
  const [processingBookings, setProcessingBookings] = useState({});
  const [trackingFocusBookingId, setTrackingFocusBookingId] = useState('');
  const processingBookingIds = useRef(new Set());
  const reportTrackingNotice = useCallback((_bookingId, message) => setTrackingNotice(message), []);
  const load = useCallback(async () => {
    try {
      const { data: firstPage } = await api.get('/bookings/my-bookings', { params: { page: 1, limit: 100 } });
      const pages = Math.max(1, Number(firstPage?.pages) || 1);
      const remaining = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => api.get('/bookings/my-bookings', { params: { page: index + 2, limit: 100 } })));
      setBookings([...(firstPage?.bookings || []), ...remaining.flatMap((response) => response.data?.bookings || [])]);
    }
    catch (err) { setError(err.response?.data?.message || 'Unable to load your bookings.'); }
  }, []);
  const loadServices = useCallback(async () => {
    try { const { data } = await api.get('/services/mine'); setServices(data?.data?.services || []); }
    catch (err) { setError(err.response?.data?.message || 'Unable to load your services.'); }
  }, []);
  useEffect(() => { load(); loadServices(); }, [load, loadServices]);
  useEffect(() => { setAutoLocationSharingConsent(user?.autoLocationSharingConsent === true); }, [user?.autoLocationSharingConsent]);
  useEffect(() => {
    if (!focusBookingId) return undefined;
    const timer = window.setTimeout(() => document.getElementById(`provider-booking-${focusBookingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    return () => window.clearTimeout(timer);
  }, [focusBookingId, bookings.length, tab]);
  useEffect(() => {
    if (!trackingFocusBookingId || tab !== 'jobs' || jobFilter !== 'active') return undefined;
    const timer = window.setTimeout(() => {
      document.getElementById(`provider-tracking-${trackingFocusBookingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTrackingFocusBookingId('');
    }, 80);
    return () => window.clearTimeout(timer);
  }, [trackingFocusBookingId, tab, jobFilter, bookings.length]);
  useEffect(() => {
    if (!socket?.on) return undefined;
    const refresh = () => { load(); };
    socket.on('new_booking_request', refresh);
    socket.on('booking_status_updated', refresh);
    socket.on('tracking_status_updated', refresh);
    socket.on('connect', refresh);
    return () => { socket.off('new_booking_request', refresh); socket.off('booking_status_updated', refresh); socket.off('tracking_status_updated', refresh); socket.off('connect', refresh); };
  }, [socket, load]);
  const updateStatus = async (bookingId, status) => {
    const booking = bookings.find((item) => item._id === bookingId);
    if (processingBookingIds.current.has(bookingId) || !canProviderTransition(booking, status)) return;
    processingBookingIds.current.add(bookingId);
    setProcessingBookings((current) => ({ ...current, [bookingId]: true }));
    setError('');
    try {
      let rejectionReason;
      if (status === 'rejected') { rejectionReason = window.prompt('Reason for declining this request?'); if (!rejectionReason?.trim()) return; }
      const { data } = await api.patch(`/bookings/${bookingId}/status`, { status, ...(rejectionReason ? { rejectionReason } : {}) });
      if (data?.booking) {
        setBookings((current) => current.map((item) => item._id === bookingId ? data.booking : item));
      }
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Status update failed.');
      await load();
    }
    finally {
      processingBookingIds.current.delete(bookingId);
      setProcessingBookings((current) => { const next = { ...current }; delete next[bookingId]; return next; });
    }
  };
  const cancelBooking = async (bookingId, cancellationReason) => {
    await api.patch(`/bookings/${bookingId}/cancel`, { cancellationReason });
    await load();
  };
  const openCustomerConversation = async (bookingId) => {
    try {
      const { data } = await api.post('/conversations', { bookingId });
      const conversationId = data?.data?.conversation?._id;
      if (!conversationId) throw new Error('The server did not return a conversation.');
      navigate(`/provider?tab=messages&conversation=${encodeURIComponent(conversationId)}`);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Could not open this customer conversation.');
    }
  };
  const openTrackingStatus = (bookingId) => {
    setJobFilter('active');
    setTrackingFocusBookingId(String(bookingId));
    if (tab !== 'jobs') navigate('/provider?tab=jobs');
  };
  const toggleAvailability = async () => {
    const next = !available;
    try { const { data } = await api.patch('/auth/availability', { isAvailable: next }); setAvailable(data?.isAvailable ?? next); updateUser({ ...user, ...(data?.data?.user || {}), isAvailable: data?.isAvailable ?? next }); }
    catch (err) { setError(err.response?.data?.message || 'Could not update availability.'); }
  };
  const saveService = async (event) => {
    event.preventDefault(); setSaving(true); setError('');
    try { await api.post('/services', { ...draft, startingPrice: Number(draft.startingPrice) }); setDraft(initialService); await loadServices(); }
    catch (err) { setError(err.response?.data?.message || 'Could not save service.'); }
    finally { setSaving(false); }
  };
  const deactivate = async (id) => { try { await api.delete(`/services/${id}`); await loadServices(); } catch (err) { setError(err.response?.data?.message || 'Could not remove service.'); } };
  const saveProfile = async (event) => {
    event.preventDefault();
    if (profileSaving) return;
    setProfileSaving(true);
    setProfileFeedback(null);
    setError('');
    try {
      const editableProfile = { ...profileDraft };
      delete editableProfile.phone;
      const { data } = await api.patch('/auth/profile', {
        ...editableProfile,
        hourlyRate: Number(profileDraft.hourlyRate),
        experienceYears: Number(profileDraft.experienceYears),
        autoLocationSharingConsent,
        ...(profileCoords ? { longitude: profileCoords[0], latitude: profileCoords[1] } : {})
      });
      const updated = data?.data?.user || data?.user;
      if (!data?.success || !updated || updated.autoLocationSharingConsent !== autoLocationSharingConsent) {
        throw new Error(data?.message || 'The server did not confirm the saved location-sharing preference.');
      }
      updateUser(updated);
      setAutoLocationSharingConsent(updated.autoLocationSharingConsent === true);
      setProfileDraft({ ...profileDraft, ...updated, address: updated.location?.address || '' });
      setProfileFeedback({ type: 'success', message: 'Profile and location-sharing consent saved.' });
    } catch (err) {
      setProfileFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Could not save profile.' });
    } finally {
      setProfileSaving(false);
    }
  };
  const tabs = [['overview', 'Overview'], ['requests', 'New requests'], ['jobs', 'Jobs'], ['completed', 'Completed jobs'], ['cancelled', 'Cancelled jobs'], ['rejected', 'Rejected requests'], ['invoices', 'Invoices'], ['notifications', 'Notifications'], ['messages', 'Messages'], ['services', 'Services & rates'], ['earnings', 'Earnings'], ['reviews', 'Reviews'], ['profile', 'Profile'], ['support', 'Help & AI Support']];
  const pending = bookings.filter(b => b.status === 'pending');
  const active = bookings.filter(b => ['accepted', 'provider_on_the_way', 'in_progress'].includes(b.status));
  const completed = bookings.filter(b => b.status === 'completed');
  const visible = tab === 'requests' ? pending : tab === 'jobs' ? filterProviderJobs(bookings, jobFilter) : tab === 'completed' ? completed : tab === 'cancelled' ? bookings.filter(b => b.status === 'cancelled') : tab === 'rejected' ? bookings.filter(b => b.status === 'rejected') : [];
  const jobCounts = getProviderJobCounts(bookings);
  return <div className="fn-page-shell min-h-full px-4 py-6 sm:px-6 lg:px-8"><div className="mx-auto max-w-7xl">
    <header className="mb-6 flex flex-col justify-between gap-4 rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-7"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-brand-green-dark">Provider workspace</p><h1 className="mt-1 text-2xl font-bold sm:text-3xl">Welcome, {user?.name?.split(' ')[0] || 'Provider'}</h1><p className="mt-1 text-sm text-slate-500">Manage requests, work and the services you offer.</p></div><div className="flex items-center gap-2 self-start sm:self-auto"><NotificationBell /><button onClick={toggleAvailability} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ${available ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}><Power size={16}/>{available ? 'Available' : 'Unavailable'}</button></div></header>
    {error && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {trackingNotice && <div role="status" className="mb-5 rounded-xl border border-brand-green/20 bg-brand-green-soft/50 p-3 text-sm text-slate-700">{trackingNotice}</div>}
    {tab === 'overview' && <><section className="grid gap-4 sm:grid-cols-3"><Metric title="New requests" value={pending.length}/><Metric title="Active jobs" value={active.length}/><Metric title="Completed jobs" value={completed.length}/></section><section className="mt-7"><h2 className="mb-3 text-xl font-bold">Latest requests</h2><BookingList bookings={pending.slice(0, 4)} updateStatus={updateStatus} processingBookings={processingBookings} onCancel={cancelBooking} onChanged={load} onMessage={openCustomerConversation}/></section></>}
    {tab === 'jobs' && <section><div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Provider workspace</p><h2 className="mt-1 text-2xl font-bold">Jobs</h2><p className="mt-1 text-sm text-slate-500">Manage every booking and job from one place.</p></div></div><div role="tablist" aria-label="Filter jobs by status" className="mb-4 flex gap-2 overflow-x-auto pb-1">{JOB_FILTERS.map((filter) => <button key={filter.id} role="tab" aria-selected={jobFilter === filter.id} type="button" onClick={() => setJobFilter(filter.id)} className={`shrink-0 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${jobFilter === filter.id ? 'border-brand-green bg-brand-green-soft text-brand-green-dark' : 'border-[#E6E8EC] bg-white text-slate-600 hover:bg-slate-50'}`}>{filter.label}<span className="ml-2 rounded-full bg-white/80 px-2 py-0.5 text-xs">{jobCounts[filter.id]}</span></button>)}</div><BookingCollection key={jobFilter} bookings={visible} focusBookingId={focusBookingId} statusOptions={[]} emptyTitle={`No ${JOB_FILTERS.find((item) => item.id === jobFilter)?.label.toLowerCase()} yet`} emptyMessage="Bookings matching this view will appear here.">{(pageBookings) => <BookingList bookings={pageBookings} updateStatus={updateStatus} processingBookings={processingBookings} onCancel={cancelBooking} onChanged={load} onMessage={openCustomerConversation} focusBookingId={focusBookingId} onViewTracking={openTrackingStatus} onViewInvoices={() => navigate('/provider?tab=invoices')}/>}</BookingCollection></section>}
    <section id="provider-tracking-sessions" aria-label="Provider location-sharing sessions" className={tab === 'jobs' && jobFilter === 'active' ? 'mt-5 space-y-3' : 'hidden'}><h3 className="text-lg font-bold">Live location sharing</h3>{active.map((booking) => <div id={`provider-tracking-${booking._id}`} key={booking._id} className="scroll-mt-24"><ProviderLocationSharing booking={booking} onNotice={reportTrackingNotice}/></div>)}</section>
    {['requests', 'completed', 'cancelled', 'rejected'].includes(tab) && <section><h2 className="mb-4 text-xl font-bold">{tabs.find(t => t[0] === tab)?.[1]}</h2><BookingCollection bookings={visible} focusBookingId={focusBookingId} statusOptions={[]} emptyTitle={`No ${tabs.find(t => t[0] === tab)?.[1].toLowerCase()} yet`}>{(pageBookings) => <BookingList bookings={pageBookings} updateStatus={updateStatus} processingBookings={processingBookings} onCancel={cancelBooking} onChanged={load} onMessage={openCustomerConversation} focusBookingId={focusBookingId} onViewInvoices={() => navigate('/provider?tab=invoices')}/>}</BookingCollection></section>}
    {tab === 'notifications' && <section className="max-w-3xl"><NotificationList /></section>}
    {tab === 'messages' && <MessagesCenter role="provider"/>}
    {tab === 'invoices' && <InvoiceSection/>}
    {tab === 'services' && <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,.8fr)]"><div><h2 className="mb-4 text-xl font-bold">Your services</h2>{services.length ? <div className="space-y-3">{services.map(s => <article key={s._id} className="flex items-start justify-between gap-3 rounded-2xl border bg-white p-4"><div><h3 className="font-bold">{s.name}</h3><p className="mt-1 text-xs capitalize text-slate-500">{s.category.replaceAll('_', ' ')} · {s.serviceArea}</p><p className="mt-2 text-sm">{s.description}</p><p className="mt-2 font-semibold">Starting at {formatINR(s.startingPrice)}</p>{!s.isActive && <span className="text-xs text-slate-400">Inactive</span>}</div>{s.isActive && <button aria-label={`Deactivate ${s.name}`} onClick={() => deactivate(s._id)} className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={17}/></button>}</article>)}</div> : <p className="rounded-2xl border bg-white p-6 text-sm text-slate-500">Add a service to make it available to customers.</p>}</div><form onSubmit={saveService} className="space-y-3 rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Add service</h2><input required minLength="3" maxLength="100" placeholder="Service name" value={draft.name} onChange={e => setDraft({...draft, name:e.target.value})} className="field"/><select value={draft.category} onChange={e => setDraft({...draft, category:e.target.value})} className="field">{SERVICE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select><textarea required minLength="10" maxLength="1000" placeholder="Describe what this service covers" value={draft.description} onChange={e => setDraft({...draft, description:e.target.value})} className="field min-h-24"/><input required type="number" min="1" max="100000" placeholder="Starting price (INR)" value={draft.startingPrice} onChange={e => setDraft({...draft, startingPrice:e.target.value})} className="field"/><input required minLength="2" maxLength="120" placeholder="Service area / city" value={draft.serviceArea} onChange={e => setDraft({...draft, serviceArea:e.target.value})} className="field"/><button disabled={saving} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-green-dark px-4 py-3 text-sm font-bold text-white disabled:opacity-60"><Plus size={16}/>{saving ? 'Saving…' : 'Add service'}</button></form></section>}
    {tab === 'earnings' && <ProviderEarnings/>}
    {tab === 'support' && <SupportCenter role="provider"/>}
    {tab === 'reviews' && <EmptyPanel icon={<Check/>} title="No review records" body="Customer reviews are not enabled in the current data model."/>}
    {tab === 'profile' && <form onSubmit={saveProfile} className="max-w-xl space-y-3 rounded-2xl border bg-white p-6"><h2 className="text-xl font-bold">Provider profile</h2><label className="block text-sm font-medium">Full name<input required minLength="2" maxLength="50" value={profileDraft.name} onChange={e => setProfileDraft({...profileDraft,name:e.target.value})} className="field mt-1"/></label><label className="block text-sm font-medium">Indian mobile number (+91)<input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength="10" value={profileDraft.phone} onChange={e => setProfileDraft({...profileDraft,phone:e.target.value.replace(/\D/g,'').slice(0,10)})} className="field mt-1"/></label><label className="block text-sm font-medium">Primary category<select value={profileDraft.serviceCategory} onChange={e => setProfileDraft({...profileDraft,serviceCategory:e.target.value})} className="field mt-1">{SERVICE_CATEGORIES.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label><label className="block text-sm font-medium">Base rate (INR/hour)<input required type="number" min="1" max="100000" value={profileDraft.hourlyRate} onChange={e => setProfileDraft({...profileDraft,hourlyRate:e.target.value})} className="field mt-1"/></label><label className="block text-sm font-medium">Experience (years)<input required type="number" min="0" max="60" value={profileDraft.experienceYears} onChange={e => setProfileDraft({...profileDraft,experienceYears:e.target.value})} className="field mt-1"/></label><label className="block text-sm font-medium">Service address<input required maxLength="200" value={profileDraft.address} onChange={e => setProfileDraft({...profileDraft,address:e.target.value})} className="field mt-1"/></label><button type="button" onClick={() => { if (!navigator.geolocation) { setError('Location is unavailable in this browser.'); return; } navigator.geolocation.getCurrentPosition(({coords: p}) => { setProfileCoords([p.longitude,p.latitude]); setError(''); }, () => setError('Location permission was not granted.'), {timeout:10000}); }} className="text-sm font-semibold text-brand-blue">{profileCoords ? 'Location attached' : 'Set current service location (optional)'}</button><label className="block text-sm font-medium">About your work<textarea maxLength="300" value={profileDraft.bio} onChange={e => setProfileDraft({...profileDraft,bio:e.target.value})} className="field mt-1"/></label><section className="rounded-xl border border-brand-green/20 bg-brand-green-soft/40 p-4"><label className="flex items-start gap-3 text-sm font-semibold"><input type="checkbox" checked={autoLocationSharingConsent} onChange={(event) => setAutoLocationSharingConsent(event.target.checked)} className="mt-1 accent-brand-green-dark"/><span>I consent to share my live location when I manually start tracking a job</span></label><p className="mt-2 text-xs leading-relaxed text-slate-600">Your location is shared with that booking’s customer only after you manually start sharing and grant browser/device permission. It stops when you stop sharing or the job ends. You can revoke this consent here.</p></section><button type="submit" disabled={profileSaving} className="rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">{profileSaving ? 'Saving…' : 'Save profile'}</button>{profileFeedback && <p role={profileFeedback.type === 'error' ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm ${profileFeedback.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{profileFeedback.message}</p>}<p className="text-xs text-slate-500">Coordinates are stored only after you explicitly choose the location option.</p></form>}
  </div></div>;
};

function Metric({ title, value }) { return <div className="rounded-2xl border bg-white p-5"><p className="text-sm text-slate-500">{title}</p><p className="mt-2 text-3xl font-bold">{value}</p></div>; }
function EmptyPanel({ icon, title, body }) { return <div className="rounded-2xl border bg-white p-10 text-center"><div className="mx-auto w-fit text-brand-green-dark">{icon}</div><h2 className="mt-3 text-lg font-bold">{title}</h2><p className="mx-auto mt-2 max-w-lg text-sm text-slate-500">{body}</p></div>; }
function BookingList({ bookings, updateStatus, processingBookings, onCancel, onChanged, onMessage, onViewTracking, focusBookingId, onViewInvoices }) {
  if (!bookings.length) return <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">Nothing here yet.</div>;
  return <div className="grid gap-4 md:grid-cols-2">{bookings.map((b) => {
    const focused = String(focusBookingId) === String(b._id);
    const customerPhone = b.customer?.phone ? `+91${String(b.customer.phone).replace(/\D/g, '').slice(-10)}` : '';
    return <article id={`provider-booking-${b._id}`} key={b._id} className={`scroll-mt-28 rounded-2xl border bg-white p-5 transition ${focused ? 'border-brand-green ring-2 ring-brand-green/20' : 'border-[#E6E8EC]'}`}>
      <div className="flex justify-between gap-2"><div><h3 className="font-bold">{b.serviceName || b.serviceCategory?.replaceAll('_', ' ')}</h3><p className="mt-1 text-sm text-slate-500">{b.customer?.name || 'Customer'}</p></div><span className="h-fit rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold capitalize text-orange-700">{b.status.replaceAll('_', ' ')}</span></div>
      {b.emergency && <p className="mt-2 text-xs font-semibold text-red-600">Emergency request</p>}
      <p className="mt-3 text-sm">{b.problemDescription}</p>
      <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><CalendarDays size={14}/>{formatIndianDate(b.scheduledDate)}{b.timeSlot ? ` · ${b.timeSlot}` : ''} · Asia/Kolkata</p>
      <dl className="mt-3 grid gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-2"><div><dt className="text-slate-500">Booking ID</dt><dd className="mt-0.5 break-all font-mono font-semibold text-slate-700">{b._id}</dd></div><div><dt className="text-slate-500">Created</dt><dd className="mt-0.5 font-semibold text-slate-700">{formatIndianDate(b.createdAt)}</dd></div><div><dt className="text-slate-500">Booking amount</dt><dd className="mt-0.5 font-semibold text-slate-700">{b.acceptedPrice?.amountPaise ? formatINR(b.acceptedPrice.amountPaise / 100) : `${formatINR(b.hourlyRate)}/hour · rate snapshot`}</dd></div>{b.cancellationReason && <div className="sm:col-span-2"><dt className="text-slate-500">Cancellation reason</dt><dd className="mt-0.5 text-slate-700">{b.cancellationReason}</dd></div>}{b.rejectionReason && <div className="sm:col-span-2"><dt className="text-slate-500">Rejection reason</dt><dd className="mt-0.5 text-slate-700">{b.rejectionReason}</dd></div>}</dl>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="Customer communication actions">
        <button type="button" onClick={() => onMessage?.(b._id)} className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-green/30 bg-white px-3 py-2 text-xs font-bold text-brand-green-dark transition hover:bg-brand-green-soft sm:text-sm"><MessageCircle size={15}/>Message Customer</button>
        {customerPhone && <a href={`tel:${customerPhone}`} className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-green-dark px-3 py-2 text-xs font-bold text-white transition hover:bg-brand-green-strong sm:text-sm"><Phone size={15}/>Call Customer · {formatIndianPhone(b.customer.phone)}</a>}
      </div>
      {['accepted', 'provider_on_the_way', 'in_progress'].includes(b.status) && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 text-xs"><span className="font-semibold text-slate-700">Live location: {b.providerConsent && b.trackingStatus === 'active' ? 'Sharing' : 'Unavailable'}</span>{b.lastLocationUpdateAt && <time className="text-slate-500" dateTime={b.lastLocationUpdateAt}>Last update {formatIndianDate(b.lastLocationUpdateAt)}</time>}<button type="button" onClick={() => onViewTracking?.(b._id)} className="min-h-11 rounded-md px-2 font-semibold text-brand-blue underline underline-offset-2 hover:text-brand-green-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue">View tracking status</button></div>}
      <BookingDetails key={`${b._id}-${focused}`} booking={b} role="provider" initialOpen={focused}/>
      <RescheduleControls booking={b} role="provider" onChanged={onChanged}/>
      {b.status === 'completed' && <BookingPricePanel key={b.updatedAt} booking={b} role="provider" onChanged={onChanged}/>}
      {b.status === 'completed' && <BookingPaymentPanel booking={b} role="provider" onChanged={onChanged}/>}
      {b.status === 'completed' && <button type="button" onClick={onViewInvoices} className="mt-3 rounded-lg border border-brand-blue/20 px-3 py-2 text-xs font-bold text-brand-blue hover:bg-brand-blue-soft">View Invoice</button>}
      {['pending', 'accepted', 'provider_on_the_way', 'in_progress'].includes(b.status) && <BookingCancelControl onCancel={(reason) => onCancel(b._id, reason)}/>}
      <div className="mt-3 flex items-center justify-between border-t pt-3"><b>{formatINR(b.hourlyRate)}/hr</b><div className="flex gap-2">{getProviderStatusActions(b).map(({ status, label }) => <button key={status} onClick={() => updateStatus(b._id, status)} disabled={Boolean(processingBookings[b._id])} className={`rounded-lg px-3 py-2 text-xs font-bold disabled:cursor-wait disabled:opacity-50 ${status === 'rejected' ? 'border text-red-600' : 'bg-brand-green-dark text-white'}`}>{processingBookings[b._id] ? 'Saving…' : label}</button>)}</div></div>
    </article>;
  })}</div>;
}
export default ProviderDashboard;

