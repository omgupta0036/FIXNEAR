import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock3, MapPin, ReceiptText } from 'lucide-react';
import { formatINR, formatIndianDate, formatIndianDay, formatIndianPhone } from '../utils/formatters';

const STATUS_LABELS = {
  pending: 'Booking requested', accepted: 'Booking accepted', rejected: 'Booking rejected',
  provider_on_the_way: 'Provider on the way', in_progress: 'Work started', completed: 'Work completed', cancelled: 'Booking cancelled'
};

const BookingDetails = ({ booking, role, initialOpen = false }) => {
  const [open, setOpen] = useState(initialOpen);
  const isProvider = role === 'provider';
  const otherPerson = isProvider ? booking.customer : booking.provider;
  const timeline = booking.statusHistory?.length
    ? [...booking.statusHistory].sort((a, b) => new Date(a.at) - new Date(b.at))
    : booking.createdAt ? [{ status: 'pending', at: booking.createdAt, actorRole: 'customer' }] : [];

  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="inline-flex items-center gap-1 text-xs font-bold text-brand-blue hover:underline">
        {open ? 'Hide booking details' : 'Booking details'} {open ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
      </button>
      {open && <section className="mt-3 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4" aria-label="Booking details">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="text-[11px] font-bold uppercase text-slate-500">Booking ID</p><code className="mt-1 block break-all text-xs text-slate-700">{booking._id}</code></div>
          <div><p className="text-[11px] font-bold uppercase text-slate-500">Current status</p><p className="mt-1 text-sm font-semibold capitalize">{STATUS_LABELS[booking.status] || booking.status}</p></div>
          <div><p className="text-[11px] font-bold uppercase text-slate-500">Service</p><p className="mt-1 text-sm font-semibold capitalize">{booking.serviceName || booking.serviceCategory?.replaceAll('_', ' ')}</p><p className="mt-0.5 text-xs capitalize text-slate-500">Category: {booking.serviceCategory?.replaceAll('_', ' ') || '—'}</p><p className="mt-2 text-xs leading-relaxed text-slate-600">{booking.serviceDescription || 'A detailed service description was not saved with this booking.'}</p>{booking.serviceArea && <p className="mt-1 text-xs text-slate-500">Provider service area: {booking.serviceArea}</p>}</div>
          <div><p className="text-[11px] font-bold uppercase text-slate-500">{isProvider ? 'Customer' : 'Provider'}</p><p className="mt-1 text-sm">{otherPerson?.name || 'Booking participant'}</p>{otherPerson?.phone && (isProvider || otherPerson.phoneVerified === true) && <p className="mt-0.5 text-xs text-slate-500">{formatIndianPhone(otherPerson.phone)}{!isProvider ? ' · verified' : ''}</p>}{!isProvider && otherPerson?.serviceCategory && <p className="mt-1 text-xs capitalize text-slate-500">Provider category: {otherPerson.serviceCategory.replaceAll('_', ' ')}</p>}{!isProvider && otherPerson?.experienceYears !== undefined && <p className="mt-1 text-xs text-slate-500">{otherPerson.experienceYears} years of experience</p>}{!isProvider && otherPerson?.bio && <p className="mt-2 text-xs leading-relaxed text-slate-600">{otherPerson.bio}</p>}</div>
          <div><p className="text-[11px] font-bold uppercase text-slate-500">Customer's reported problem</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{booking.problemDescription || 'No problem description was saved.'}</p>{booking.emergency && <p className="mt-1 text-xs font-bold text-rose-700">Emergency request</p>}</div>
          <div><p className="text-[11px] font-bold uppercase text-slate-500">Scheduled appointment</p><p className="mt-1 text-sm">{formatIndianDay(booking.scheduledDate)}{booking.timeSlot ? ` · ${booking.timeSlot}` : ''}</p><p className="mt-0.5 text-xs text-slate-500">12-hour appointment window · Asia/Kolkata</p></div>
          <div><p className="text-[11px] font-bold uppercase text-slate-500">Created</p><p className="mt-1 text-sm">{formatIndianDate(booking.createdAt)}</p></div>
          {booking.customerLocation?.address && <div className="sm:col-span-2"><p className="text-[11px] font-bold uppercase text-slate-500">Service address</p><p className="mt-1 flex items-start gap-1.5 text-sm"><MapPin size={15} className="mt-0.5 shrink-0 text-brand-green-dark"/>{booking.customerLocation.address}</p></div>}
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><ReceiptText size={14}/>Price details</p>
          <div className="mt-2 flex justify-between gap-3 text-sm"><span>Agreed service rate</span><b>{formatINR(booking.hourlyRate)}/hour</b></div>
          <p className="mt-1 text-xs text-slate-500">No tax, travel fee or payment is recorded in this booking.</p>
        </div>

        <div>
          <h4 className="flex items-center gap-1.5 text-sm font-bold"><Clock3 size={15} className="text-brand-green-dark"/>Booking timeline</h4>
          {timeline.length ? <ol className="mt-3 space-y-3 border-l-2 border-[#E6E8EC] pl-4">{timeline.map((event, index) => <li key={`${event.status}-${event.at}-${index}`} className="relative"><span className="absolute -left-[1.32rem] top-1 h-2.5 w-2.5 rounded-full bg-brand-green-dark ring-4 ring-brand-green-soft"/><p className="text-sm font-semibold">{STATUS_LABELS[event.status] || event.status}</p><time className="text-xs text-slate-500" dateTime={event.at}>{formatIndianDate(event.at)}</time>{event.note && <p className="mt-0.5 text-xs text-slate-600">{event.note}</p>}</li>)}</ol> : <p className="mt-2 text-xs text-slate-500">No recorded status timestamps are available.</p>}
          {!booking.statusHistory?.length && <p className="mt-2 text-xs text-slate-500">Earlier status change timestamps are unavailable for this booking.</p>}
        </div>

        {booking.rejectionReason && <div className="rounded-xl border border-rose-100 bg-rose-50 p-3"><p className="text-xs font-bold text-rose-800">Provider rejection reason</p><p className="mt-1 text-sm text-rose-700">{booking.rejectionReason}</p></div>}
        {booking.cancellationReason && <div className="rounded-xl border border-rose-100 bg-rose-50 p-3"><p className="text-xs font-bold text-rose-800">Cancellation details</p><p className="mt-1 text-sm text-rose-700">{booking.cancellationReason}</p>{booking.cancelledAt && <time className="mt-1 block text-xs text-rose-600" dateTime={booking.cancelledAt}>{formatIndianDate(booking.cancelledAt)} · cancelled by {booking.cancelledBy ? String(booking.cancelledBy) === String(booking.customer?._id) ? 'customer' : 'provider' : 'participant'}</time>}</div>}
        {!!booking.rescheduleRequests?.length && <div><h4 className="text-sm font-bold">Reschedule history</h4><ol className="mt-2 space-y-2">{booking.rescheduleRequests.map((request) => <li key={request.requestId} className="rounded-xl border border-slate-200 bg-white p-3 text-xs"><p className="font-semibold">Requested: {formatIndianDay(request.requestedDate)} · {request.requestedTimeSlot}</p><p className="mt-1 capitalize text-slate-600">{request.status}{request.decidedByRole ? ` by ${request.decidedByRole}` : ' · awaiting provider'}</p><time className="mt-1 block text-slate-500" dateTime={request.requestedAt}>Requested {formatIndianDate(request.requestedAt)}</time>{request.decidedAt && <time className="mt-0.5 block text-slate-500" dateTime={request.decidedAt}>Decision {formatIndianDate(request.decidedAt)}</time>}{request.decisionReason && <p className="mt-1 text-slate-600">{request.decisionReason}</p>}</li>)}</ol></div>}
      </section>}
    </div>
  );
};

export default BookingDetails;
