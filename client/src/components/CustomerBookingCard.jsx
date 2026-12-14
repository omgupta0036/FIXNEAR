import { forwardRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, MapPin, MessageCircle, Navigation, Phone, UserRound } from 'lucide-react';
import api from '../services/api';
import { formatINR, formatIndianDay, formatIndianPhone } from '../utils/formatters';
import BookingDetails from './BookingDetails';
import BookingCancelControl from './BookingCancelControl';
import RescheduleControls from './RescheduleControls';
import LiveTrackingMap from './LiveTrackingMap';
import BookingServiceMap from './BookingServiceMap';
import BookingPaymentPanel from './BookingPaymentPanel';
import BookingPricePanel from './BookingPricePanel';
import { canCustomerCancelBooking, canCustomerOpenTracking, canShowVerifiedProviderPhone } from '../utils/customerDashboard';

const CustomerBookingCard = forwardRef(({ booking, onRefresh, onCancel, focused = false }, ref) => {
  const navigate = useNavigate();
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [messageError, setMessageError] = useState('');
  const provider = booking.provider || {};
  const canTrack = canCustomerOpenTracking(booking);
  const verifiedPhone = canShowVerifiedProviderPhone(provider);
  const serviceTitle = booking.serviceName || booking.serviceCategory?.replaceAll('_', ' ') || 'Home service';
  const openProviderConversation = async () => {
    setMessageError('');
    try {
      const { data } = await api.post('/conversations', { bookingId: booking._id });
      const conversationId = data?.data?.conversation?._id;
      if (!conversationId) throw new Error('The server did not return a conversation.');
      navigate(`/customer?section=messages&conversation=${encodeURIComponent(conversationId)}`);
    } catch (error) { setMessageError(error.response?.data?.message || error.message || 'Could not open this conversation.'); }
  };

  return <article ref={ref} id={`customer-booking-${booking._id}`} className={`min-w-0 scroll-mt-28 overflow-hidden rounded-2xl border bg-white shadow-sm ${focused ? 'border-brand-green ring-2 ring-brand-green/20' : 'border-[#E6E8EC]'}`}>
    <div className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-wide text-brand-green-dark">{booking.serviceCategory?.replaceAll('_', ' ') || 'Service category'}</p><h3 className="mt-1 text-lg font-bold capitalize text-slate-900">{serviceTitle}</h3><p className="mt-1 text-sm text-slate-600">{booking.problemDescription || 'No problem description was saved.'}</p></div>
        <span className="shrink-0 rounded-full bg-brand-amber-soft px-3 py-1.5 text-xs font-bold capitalize text-[#86500f]">{booking.status?.replaceAll('_', ' ')}</span>
      </div>
      {booking.emergency && <p className="mt-3 inline-flex rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700">Emergency request</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-slate-50 p-3"><p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><UserRound size={13}/>Service provider</p><p className="mt-1 text-sm font-semibold">{provider.name || 'Provider details unavailable'}</p>{provider.serviceCategory && <p className="mt-0.5 text-xs capitalize text-slate-600">{provider.serviceCategory.replaceAll('_', ' ')}</p>}{verifiedPhone && <a className="mt-1 inline-block text-xs font-semibold text-brand-blue" href={`tel:+91${String(provider.phone).replace(/\D/g, '').slice(-10)}`}>{formatIndianPhone(provider.phone)}</a>}</div>
        <div className="rounded-xl bg-slate-50 p-3"><p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><CalendarDays size={13}/>Appointment</p><p className="mt-1 text-sm font-semibold">{formatIndianDay(booking.scheduledDate)}{booking.timeSlot ? ` · ${booking.timeSlot}` : ''}</p><p className="mt-0.5 text-xs text-slate-500">Asia/Kolkata</p></div>
      </div>

      <div className="mt-3 rounded-xl border border-slate-100 p-3"><p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><MapPin size={13}/>Service address</p><p className="mt-1 text-sm text-slate-700">{booking.customerLocation?.address || 'No service address was saved.'}</p><BookingServiceMap coordinates={booking.customerLocation?.coordinates} address={booking.customerLocation?.address}/></div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-3"><div><p className="text-xs text-slate-500">Agreed service rate</p><p className="font-bold">{formatINR(booking.hourlyRate)}/hour</p><p className="mt-1 text-[11px] text-slate-500">Booking ID · <code>{String(booking._id || '').slice(-8)}</code></p></div><div className="text-right"><p className="text-xs text-slate-500">Booking created</p><p className="text-xs font-medium text-slate-700">{formatIndianDay(booking.createdAt)}</p></div></div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {booking.provider && <button type="button" onClick={openProviderConversation} className="inline-flex items-center gap-2 rounded-xl border border-brand-green/30 px-3.5 py-2.5 text-sm font-bold text-brand-green-dark hover:bg-brand-green-soft"><MessageCircle size={15}/>Message Provider</button>}
        {verifiedPhone && <a href={`tel:+91${String(provider.phone).replace(/\D/g, '').slice(-10)}`} className="inline-flex items-center gap-2 rounded-xl border border-[#E6E8EC] bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"><Phone size={15}/>Call Provider</a>}
        {canTrack && <button type="button" aria-expanded={trackingOpen} onClick={() => setTrackingOpen((open) => !open)} className="inline-flex items-center gap-2 rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-green-strong"><Navigation size={15}/>{trackingOpen ? 'Hide tracking' : 'Track Provider'}</button>}
        {canCustomerCancelBooking(booking) && <BookingCancelControl onCancel={(reason) => onCancel(booking._id, reason)}/>}
        <BookingDetails booking={booking} role="customer"/>
      </div>
      {messageError && <p role="alert" className="mt-2 text-xs text-rose-700">{messageError}</p>}
      {booking.status === 'completed' && <BookingPricePanel key={booking.updatedAt} booking={booking} role="customer" onChanged={onRefresh}/>}
      {booking.status === 'completed' && <BookingPaymentPanel booking={booking} role="customer" onChanged={onRefresh}/>}
      {canTrack && trackingOpen && <LiveTrackingMap booking={booking}/>}
      <RescheduleControls booking={booking} role="customer" onChanged={onRefresh}/>
    </div>
  </article>;
});
CustomerBookingCard.displayName = 'CustomerBookingCard';

export default CustomerBookingCard;
